"""Student view and Opening view endpoints with full eligibility breakdown & company score ranking."""
from fastapi import APIRouter, HTTPException, Query, Request

from api.schemas import CreateOpeningRequest, UpdateCapacityRequest
from core.algorithms.evaluator import ALGORITHMS
from core.auth import authorize_core_endpoint
from core.config import KINDS
from core.org_metadata import get_org_meta
from core.security import record_audit
from db.database import ensure_operational_schema, get_connection, run_all_algorithms_and_persist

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
            SELECT d.run_id, d.algorithm, d.kind, d.opening_id, o.org_name, o.title, o.logo_url, o.brand_color,
                   o.package_display, d.pref_rank, d.is_manual_override, d.offer_status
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
                    "run_id": r["run_id"],
                    "opening_id": r["opening_id"],
                    "org_name": r["org_name"],
                    "title": r["title"],
                    "logo_url": r["logo_url"],
                    "brand_color": r["brand_color"],
                    "package_display": r["package_display"],
                    "pref_rank": r["pref_rank"],
                    "is_manual_override": bool(r["is_manual_override"]),
                    "offer_status": r["offer_status"] or "PENDING",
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
            SELECT d.run_id, d.student_id, d.is_manual_override, d.offer_status
            FROM v_allocation_detail d
            WHERE d.opening_id = ? AND d.algorithm = ?
            """,
            (opening_id, algorithm),
        ).fetchall()
        active_run_id = seated_rows[0]["run_id"] if seated_rows else None
        if active_run_id is None:
            r_row = conn.execute(
                "SELECT run_id FROM v_latest_algo_run WHERE kind = ? AND algorithm = ?",
                (op["kind"], algorithm),
            ).fetchone()
            active_run_id = r_row["run_id"] if r_row else None
        seated_map = {
            r["student_id"]: {
                "is_manual_override": bool(r["is_manual_override"]),
                "offer_status": r["offer_status"] or "PENDING",
            }
            for r in seated_rows
        }

        applicants = [
            {
                **dict(r),
                "seated": r["student_id"] in seated_map,
                "is_manual_override": seated_map.get(r["student_id"], {}).get("is_manual_override", False),
                "offer_status": seated_map.get(r["student_id"], {}).get("offer_status"),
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
        for sid, info in seated_map.items():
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
                        "is_manual_override": info["is_manual_override"],
                        "offer_status": info["offer_status"],
                    })

        return {
            "opening": {
                **dict(op),
                "branches": branches,
                "skills": skills,
                "filled": len(seated_map),
                "run_id": active_run_id,
            },
            "algorithm": algorithm,
            "applicants": applicants,
        }
    finally:
        conn.close()


@router.post("/openings")
def create_opening(payload: CreateOpeningRequest, request: Request):
    """Add a new company, internship, or faculty project mid-drive and optionally re-solve allocations."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        actor = authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        org_clean = payload.org_name.strip()
        existing = conn.execute(
            "SELECT opening_id FROM opening WHERE LOWER(org_name) = LOWER(?) AND kind = ?",
            (org_clean, payload.kind),
        ).fetchone()
        if existing:
            raise HTTPException(
                status_code=409,
                detail=f"Opening '{org_clean}' already exists in {payload.kind}. Adjust its capacity instead.",
            )

        meta = get_org_meta(org_clean, payload.kind, payload.title)
        cur = conn.execute(
            """
            INSERT INTO opening(
                org_name, kind, title, domain, logo_url, brand_color,
                package_display, location, capacity, min_cgpa, max_backlogs
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                org_clean,
                payload.kind,
                (payload.title or "").strip() or meta["title"],
                meta["domain"],
                meta["logo_url"],
                meta["brand_color"],
                (payload.package_display or "").strip() or meta["package_display"],
                (payload.location or "").strip() or meta["location"],
                payload.capacity,
                round(payload.min_cgpa, 2),
                payload.max_backlogs,
            ),
        )
        oid = int(cur.lastrowid)

        branches = [b.strip().upper() for b in payload.branches if b.strip()] or ["CSE", "IT", "ECE"]
        conn.executemany(
            "INSERT OR IGNORE INTO opening_branch(opening_id, branch) VALUES (?, ?)",
            [(oid, b) for b in branches],
        )

        for sk_raw in payload.skills:
            sk = sk_raw.strip().lower()
            if not sk:
                continue
            sk_row = conn.execute("SELECT skill_id FROM skill WHERE LOWER(skill_name) = ?", (sk,)).fetchone()
            if sk_row:
                sk_id = int(sk_row["skill_id"])
            else:
                sk_id = int(conn.execute("INSERT INTO skill(skill_name) VALUES (?)", (sk,)).lastrowid)
            conn.execute(
                "INSERT OR IGNORE INTO opening_skill(opening_id, skill_id) VALUES (?, ?)",
                (oid, sk_id),
            )

        runs_updated = 0
        if payload.rerun_matching:
            runs = run_all_algorithms_and_persist(conn)
            runs_updated = len(runs)
        record_audit(
            conn,
            "CREATE_OPENING",
            "opening",
            oid,
            {"org_name": org_clean, "kind": payload.kind, "capacity": payload.capacity},
            actor=actor,
        )
        conn.commit()
        return {
            "status": "ok",
            "opening_id": oid,
            "org_name": org_clean,
            "kind": payload.kind,
            "runs_updated": runs_updated,
        }
    finally:
        conn.close()


@router.patch("/openings/{opening_id}/capacity")
def update_opening_capacity(opening_id: int, payload: UpdateCapacityRequest, request: Request):
    """Update seat capacity for an opening mid-drive (protected against shrinking below filled seats)."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        actor = authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        op = conn.execute("SELECT * FROM opening WHERE opening_id = ?", (opening_id,)).fetchone()
        if not op:
            raise HTTPException(status_code=404, detail=f"Opening {opening_id} not found.")

        max_filled_row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM v_allocation_detail WHERE opening_id = ? AND algorithm = 'MinCostMaxFlow'",
            (opening_id,),
        ).fetchone()
        currently_filled = int(max_filled_row["cnt"]) if max_filled_row else 0
        if payload.capacity < currently_filled and not payload.rerun_matching:
            raise HTTPException(
                status_code=409,
                detail=f"Cannot shrink capacity below {currently_filled} seated students without re-running solvers.",
            )

        conn.execute(
            "UPDATE opening SET capacity = ? WHERE opening_id = ?",
            (payload.capacity, opening_id),
        )
        runs_updated = 0
        if payload.rerun_matching:
            runs = run_all_algorithms_and_persist(conn)
            runs_updated = len(runs)
        record_audit(
            conn,
            "UPDATE_CAPACITY",
            "opening",
            opening_id,
            {"org_name": op["org_name"], "old_capacity": op["capacity"], "new_capacity": payload.capacity},
            actor=actor,
        )
        conn.commit()
        return {
            "status": "ok",
            "opening_id": opening_id,
            "org_name": op["org_name"],
            "capacity": payload.capacity,
            "runs_updated": runs_updated,
        }
    finally:
        conn.close()
