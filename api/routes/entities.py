"""Student view and Opening view endpoints with full eligibility breakdown & company score ranking."""
from fastapi import APIRouter, HTTPException, Query

from core.algorithms.evaluator import ALGORITHMS
from core.config import KINDS
from db.database import get_connection

router = APIRouter(prefix="/api", tags=["entities"])


@router.get("/students")
def list_students(
    search: str = Query("", max_length=100),
    branch: str = Query("", max_length=20),
):
    """List students with skills count and MinCostMaxFlow placement summary."""
    conn = get_connection()
    try:
        q = """
        SELECT s.student_id, s.roll_no, s.name, s.branch, s.cgpa, s.cgpa_imputed, s.backlogs,
               (SELECT COUNT(*) FROM student_skill ss WHERE ss.student_id = s.student_id) AS skill_count,
               (SELECT o.org_name FROM v_final_allocation f
                 JOIN opening o ON o.opening_id = f.opening_id
                WHERE f.student_id = s.student_id AND f.kind = 'PLACEMENT' LIMIT 1) AS placement_org,
               (SELECT o.org_name FROM v_final_allocation f
                 JOIN opening o ON o.opening_id = f.opening_id
                WHERE f.student_id = s.student_id AND f.kind = 'INTERNSHIP' LIMIT 1) AS internship_org,
               (SELECT o.org_name FROM v_final_allocation f
                 JOIN opening o ON o.opening_id = f.opening_id
                WHERE f.student_id = s.student_id AND f.kind = 'PROJECT' LIMIT 1) AS project_org
        FROM student s
        WHERE 1 = 1
        """
        params: list[str] = []
        if search.strip():
            like = f"%{search.strip()}%"
            q += " AND (s.roll_no LIKE ? OR s.name LIKE ?)"
            params.extend([like, like])
        if branch.strip():
            q += " AND s.branch = ?"
            params.append(branch.strip().upper())
        q += " ORDER BY s.roll_no"
        return {"students": [dict(r) for r in conn.execute(q, params).fetchall()]}
    finally:
        conn.close()


@router.get("/students/{student_id}")
def get_student_detail(student_id: int):
    """Return full student profile, per-opening eligibility with failure reasons, preferences, and all-algo seats."""
    conn = get_connection()
    try:
        st = conn.execute("SELECT * FROM student WHERE student_id = ?", (student_id,)).fetchone()
        if not st:
            raise HTTPException(status_code=404, detail=f"Student {student_id} not found.")

        student_skills = {
            r["skill_name"]
            for r in conn.execute(
                "SELECT sk.skill_name FROM student_skill ss JOIN skill sk ON sk.skill_id = ss.skill_id WHERE ss.student_id = ?",
                (student_id,),
            ).fetchall()
        }
        prefs = {
            r["opening_id"]: r["rank"]
            for r in conn.execute(
                "SELECT opening_id, rank FROM preference WHERE student_id = ?",
                (student_id,),
            ).fetchall()
        }

        openings = conn.execute("SELECT * FROM opening ORDER BY kind, org_name").fetchall()
        eligibility_list = []
        for op in openings:
            oid = op["opening_id"]
            allowed_branches = [
                r["branch"]
                for r in conn.execute("SELECT branch FROM opening_branch WHERE opening_id = ?", (oid,)).fetchall()
            ]
            req_skills = [
                r["skill_name"]
                for r in conn.execute(
                    "SELECT sk.skill_name FROM opening_skill os JOIN skill sk ON sk.skill_id = os.skill_id WHERE os.opening_id = ?",
                    (oid,),
                ).fetchall()
            ]
            matched_skills = sorted(student_skills.intersection(req_skills))
            reasons = []
            if st["cgpa"] < op["min_cgpa"]:
                reasons.append(f"CGPA {st['cgpa']:.2f} < min {op['min_cgpa']:.1f}")
            if st["backlogs"] > op["max_backlogs"]:
                reasons.append(f"Backlogs {st['backlogs']} > max {op['max_backlogs']}")
            if st["branch"] not in allowed_branches:
                reasons.append(f"Branch {st['branch']} not in {', '.join(allowed_branches)}")
            if not matched_skills:
                reasons.append("0 required skills matched")

            pref_rank = prefs.get(oid)
            eligible = len(reasons) == 0
            score = (
                int(round(50.0 * len(matched_skills) / max(len(req_skills), 1) + 5.0 * st["cgpa"]))
                if eligible
                else 0
            )
            eligibility_list.append({
                "opening_id": oid,
                "org_name": op["org_name"],
                "kind": op["kind"],
                "title": op["title"],
                "capacity": op["capacity"],
                "min_cgpa": op["min_cgpa"],
                "max_backlogs": op["max_backlogs"],
                "allowed_branches": allowed_branches,
                "required_skills": req_skills,
                "matched_skills": matched_skills,
                "eligible": eligible,
                "preferred": pref_rank is not None,
                "pref_rank": pref_rank,
                "in_bipartite_graph": eligible and (pref_rank is not None),
                "score": score,
                "ineligibility_reasons": reasons,
            })

        # Sort preferences cleanly per category
        preferences_by_kind = {
            k: sorted(
                [e for e in eligibility_list if e["kind"] == k and e["preferred"]],
                key=lambda x: x["pref_rank"],
            )
            for k in KINDS
        }

        # Allocations across all 6 algorithms x 3 categories
        alloc_rows = conn.execute(
            """
            SELECT d.algorithm, d.kind, d.opening_id, o.org_name, o.title, o.logo_url, o.brand_color,
                   o.package_display, d.pref_rank, d.is_manual_override
            FROM v_allocation_detail d
            JOIN opening o ON o.opening_id = d.opening_id
            WHERE d.student_id = ?
            """,
            (student_id,),
        ).fetchall()
        alloc_grid: dict[str, dict[str, dict | None]] = {
            alg: {k: None for k in KINDS} for alg in ALGORITHMS
        }
        for r in alloc_rows:
            if r["algorithm"] in alloc_grid and r["kind"] in alloc_grid[r["algorithm"]]:
                alloc_grid[r["algorithm"]][r["kind"]] = {
                    "opening_id": r["opening_id"],
                    "org_name": r["org_name"],
                    "title": r["title"],
                    "logo_url": r["logo_url"],
                    "brand_color": r["brand_color"],
                    "package_display": r["package_display"],
                    "pref_rank": r["pref_rank"],
                    "is_manual_override": bool(r["is_manual_override"]),
                }

        return {
            "student": {**dict(st), "skills": sorted(student_skills)},
            "preferences_by_kind": preferences_by_kind,
            "openings_eligibility": eligibility_list,
            "allocations_by_algorithm": alloc_grid,
        }
    finally:
        conn.close()


@router.get("/openings")
def list_openings(
    kind: str = Query("", max_length=20),
    algorithm: str = Query(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    ),
):
    """List openings with capacity, filled seats, and applicant counts."""
    conn = get_connection()
    try:
        q = """
        SELECT o.opening_id, o.org_name, o.kind, o.title, o.domain, o.logo_url, o.brand_color,
               o.package_display, o.location, o.capacity, o.min_cgpa, o.max_backlogs,
               (SELECT COUNT(*) FROM v_candidate_edges e WHERE e.opening_id = o.opening_id) AS eligible_applicants,
               (SELECT COUNT(*) FROM v_allocation_detail d
                 WHERE d.opening_id = o.opening_id AND d.algorithm = ?) AS filled
        FROM opening o
        WHERE 1 = 1
        """
        params: list[str] = [algorithm]
        if kind.strip():
            q += " AND o.kind = ?"
            params.append(kind.strip().upper())
        q += " ORDER BY o.kind, o.org_name"
        return {"openings": [dict(r) for r in conn.execute(q, params).fetchall()]}
    finally:
        conn.close()


@router.get("/openings/{opening_id}")
def get_opening_detail(
    opening_id: int,
    algorithm: str = Query(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    ),
):
    """Return opening rules, eligible applicants ranked by company score, and seated students."""
    conn = get_connection()
    try:
        op = conn.execute("SELECT * FROM opening WHERE opening_id = ?", (opening_id,)).fetchone()
        if not op:
            raise HTTPException(status_code=404, detail=f"Opening {opening_id} not found.")

        branches = [
            r["branch"]
            for r in conn.execute("SELECT branch FROM opening_branch WHERE opening_id = ? ORDER BY branch", (opening_id,)).fetchall()
        ]
        skills = [
            r["skill_name"]
            for r in conn.execute(
                "SELECT sk.skill_name FROM opening_skill os JOIN skill sk ON sk.skill_id = os.skill_id WHERE os.opening_id = ? ORDER BY sk.skill_name",
                (opening_id,),
            ).fetchall()
        ]

        seated_rows = conn.execute(
            """
            SELECT d.student_id, d.is_manual_override
            FROM v_allocation_detail d
            WHERE d.opening_id = ? AND d.algorithm = ?
            """,
            (opening_id, algorithm),
        ).fetchall()
        seated_map = {r["student_id"]: bool(r["is_manual_override"]) for r in seated_rows}

        applicants = [
            {
                **dict(r),
                "seated": r["student_id"] in seated_map,
                "is_manual_override": seated_map.get(r["student_id"], False),
            }
            for r in conn.execute(
                """
                SELECT s.student_id, s.roll_no, s.name, s.branch, s.cgpa, s.backlogs,
                       e.pref_rank, e.skills_matched, e.skills_required, e.score
                FROM v_candidate_edges e
                JOIN student s ON s.student_id = e.student_id
                WHERE e.opening_id = ?
                ORDER BY e.score DESC, e.cgpa DESC, s.student_id
                """,
                (opening_id,),
            ).fetchall()
        ]

        # Ensure manually overridden students who weren't in v_candidate_edges are still visible in seated roster.
        applicant_ids = {a["student_id"] for a in applicants}
        for sid, is_ovr in seated_map.items():
            if sid not in applicant_ids:
                st = conn.execute(
                    "SELECT student_id, roll_no, name, branch, cgpa, backlogs FROM student WHERE student_id = ?",
                    (sid,),
                ).fetchone()
                if st:
                    applicants.append({
                        **dict(st),
                        "pref_rank": None,
                        "skills_matched": 0,
                        "skills_required": len(skills),
                        "score": 0,
                        "seated": True,
                        "is_manual_override": is_ovr,
                    })

        return {
            "opening": {
                **dict(op),
                "branches": branches,
                "skills": skills,
                "filled": len(seated_map),
            },
            "algorithm": algorithm,
            "applicants": applicants,
        }
    finally:
        conn.close()
