"""Manual override endpoints (guarded by SQLite capacity triggers) and CSV/report exports."""
import csv
import io
import sqlite3

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse

from api.schemas import ManualOverrideRequest, OfferStatusRequest
from core.algorithms.evaluator import evaluate
from core.config import KINDS
from db.database import ensure_operational_schema, get_connection, load_instance_from_db

router = APIRouter(prefix="/api", tags=["overrides-and-export"])


@router.get("/overrides/context")
def get_override_context(
    kind: str = Query("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$"),
    algorithm: str = Query(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    ),
):
    """Return active run_id, student placements, and opening capacities for Manual Override screen."""
    conn = get_connection()
    try:
        run_row = conn.execute(
            "SELECT * FROM v_latest_algo_run WHERE kind = ? AND algorithm = ?",
            (kind, algorithm),
        ).fetchone()
        if not run_row:
            raise HTTPException(status_code=404, detail=f"No run found for {algorithm} ({kind}).")
        run_id = run_row["run_id"]

        students = [
            dict(r)
            for r in conn.execute(
                """
                SELECT s.student_id, s.roll_no, s.name, s.branch, s.cgpa, s.backlogs,
                       a.opening_id AS current_opening_id,
                       o.org_name AS current_org_name,
                       a.is_manual_override
                FROM student s
                LEFT JOIN allocation a ON a.student_id = s.student_id AND a.run_id = ?
                LEFT JOIN opening o ON o.opening_id = a.opening_id
                ORDER BY s.roll_no
                """,
                (run_id,),
            ).fetchall()
        ]

        openings = [
            dict(r)
            for r in conn.execute(
                """
                SELECT o.opening_id, o.org_name, o.kind, o.title, o.logo_url, o.brand_color,
                       o.package_display, o.capacity, o.min_cgpa, o.max_backlogs,
                       COUNT(a.student_id) AS filled
                FROM opening o
                LEFT JOIN allocation a ON a.opening_id = o.opening_id AND a.run_id = ?
                WHERE o.kind = ?
                GROUP BY o.opening_id
                ORDER BY o.org_name
                """,
                (run_id, kind),
            ).fetchall()
        ]

        return {
            "run": dict(run_row),
            "students": students,
            "openings": openings,
        }
    finally:
        conn.close()


@router.post("/overrides/move")
def manual_override_move(payload: ManualOverrideRequest):
    """Move or unassign a student in a run. DB trigger trg_capacity/trg_capacity_update enforces capacity."""
    conn = get_connection()
    try:
        run_row = conn.execute("SELECT * FROM algo_run WHERE run_id = ?", (payload.run_id,)).fetchone()
        if not run_row:
            raise HTTPException(status_code=404, detail=f"Run {payload.run_id} not found.")

        student = conn.execute("SELECT * FROM student WHERE student_id = ?", (payload.student_id,)).fetchone()
        if not student:
            raise HTTPException(status_code=404, detail=f"Student {payload.student_id} not found.")

        existing = conn.execute(
            "SELECT opening_id FROM allocation WHERE run_id = ? AND student_id = ?",
            (payload.run_id, payload.student_id),
        ).fetchone()

        if payload.target_opening_id is None:
            conn.execute(
                "DELETE FROM allocation WHERE run_id = ? AND student_id = ?",
                (payload.run_id, payload.student_id),
            )
            action_msg = f"Unassigned {student['name']} ({student['roll_no']}) from run #{payload.run_id}."
        else:
            op = conn.execute("SELECT * FROM opening WHERE opening_id = ?", (payload.target_opening_id,)).fetchone()
            if not op:
                raise HTTPException(status_code=404, detail=f"Target opening {payload.target_opening_id} not found.")
            if op["kind"] != run_row["kind"]:
                raise HTTPException(
                    status_code=400,
                    detail=f"Category mismatch: cannot assign a {op['kind']} opening inside a {run_row['kind']} run.",
                )

            try:
                if existing:
                    if existing["opening_id"] == payload.target_opening_id:
                        return {"status": "unchanged", "message": "Student is already assigned to that opening."}
                    conn.execute(
                        "UPDATE allocation SET opening_id = ?, is_manual_override = 1 WHERE run_id = ? AND student_id = ?",
                        (payload.target_opening_id, payload.run_id, payload.student_id),
                    )
                else:
                    conn.execute(
                        "INSERT INTO allocation(run_id, student_id, opening_id, is_manual_override) VALUES (?, ?, ?, 1)",
                        (payload.run_id, payload.student_id, payload.target_opening_id),
                    )
            except sqlite3.IntegrityError as exc:
                conn.rollback()
                filled = conn.execute(
                    "SELECT COUNT(*) FROM allocation WHERE run_id = ? AND opening_id = ?",
                    (payload.run_id, payload.target_opening_id),
                ).fetchone()[0]
                raise HTTPException(
                    status_code=409,
                    detail=(
                        f"Database trigger rejected move ({exc}): '{op['org_name']}' is at full capacity "
                        f"({filled}/{op['capacity']} seats filled)."
                    ),
                ) from exc

            action_msg = (
                f"Moved {student['name']} ({student['roll_no']}) -> {op['org_name']} "
                f"(DB capacity trigger validated)."
            )

        # Recompute aggregate run metrics while tolerating manual overrides outside v_candidate_edges.
        inst = load_instance_from_db(conn, run_row["kind"])
        curr_rows = conn.execute(
            "SELECT student_id, opening_id FROM allocation WHERE run_id = ?",
            (payload.run_id,),
        ).fetchall()
        assign = {r["student_id"]: r["opening_id"] for r in curr_rows}
        eligible_assign = {sid: oid for sid, oid in assign.items() if (sid, oid) in inst.rank}
        metrics = evaluate(inst, eligible_assign)

        conn.execute(
            """
            UPDATE algo_run
               SET matched = ?, avg_rank = ?, top_choice = ?, blocking_pairs = ?
             WHERE run_id = ?
            """,
            (
                len(assign),
                metrics["avg_rank"],
                metrics["top_choice"],
                metrics["blocking_pairs"],
                payload.run_id,
            ),
        )
        conn.commit()
        updated_run = dict(conn.execute("SELECT * FROM algo_run WHERE run_id = ?", (payload.run_id,)).fetchone())
        return {
            "status": "ok",
            "message": action_msg,
            "run": updated_run,
        }
    finally:
        conn.close()


@router.post("/overrides/offer-status")
def update_offer_status(payload: OfferStatusRequest):
    """Record student offer acceptance status (PENDING / ACCEPTED / DECLINED / HOLD) for a seated allocation."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        row = conn.execute(
            "SELECT * FROM allocation WHERE run_id = ? AND student_id = ?",
            (payload.run_id, payload.student_id),
        ).fetchone()
        if not row:
            raise HTTPException(
                status_code=404,
                detail="No seated allocation found for this student in the selected run.",
            )
        conn.execute(
            """
            UPDATE allocation
               SET offer_status = ?, offer_updated_at = datetime('now')
             WHERE run_id = ? AND student_id = ?
            """,
            (payload.offer_status, payload.run_id, payload.student_id),
        )
        conn.commit()
        return {
            "status": "ok",
            "run_id": payload.run_id,
            "student_id": payload.student_id,
            "offer_status": payload.offer_status,
        }
    finally:
        conn.close()


@router.get("/export/shortlist/{opening_id}")
def export_opening_shortlist_csv(
    opening_id: int,
    algorithm: str = Query(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    ),
):
    """Stream an HR interview shortlist CSV for an opening ordered by company score descending."""
    conn = get_connection(read_only=True)
    try:
        op = conn.execute("SELECT * FROM opening WHERE opening_id = ?", (opening_id,)).fetchone()
        if not op:
            raise HTTPException(status_code=404, detail=f"Opening {opening_id} not found.")

        seated_map = {
            r["student_id"]: r["offer_status"] or "PENDING"
            for r in conn.execute(
                "SELECT student_id, offer_status FROM v_allocation_detail WHERE opening_id = ? AND algorithm = ?",
                (opening_id, algorithm),
            ).fetchall()
        }
        rows = conn.execute(
            """
            SELECT s.student_id, s.roll_no, s.name, s.branch, s.cgpa, s.backlogs,
                   e.pref_rank, e.skills_matched, e.skills_required, e.score
            FROM v_candidate_edges e
            JOIN student s ON s.student_id = e.student_id
            WHERE e.opening_id = ?
            ORDER BY e.score DESC, e.cgpa DESC, s.roll_no
            """,
            (opening_id,),
        ).fetchall()

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "Company / Guide", "Category", "Company Score", "Pref Rank", "Roll No",
            "Student Name", "Branch", "CGPA", "Backlogs", "Skills Matched", "Seated", "Offer Status",
        ])
        for r in rows:
            sid = r["student_id"]
            seated = "Yes" if sid in seated_map else "No"
            status = seated_map.get(sid, "-")
            writer.writerow([
                op["org_name"], op["kind"], r["score"], r["pref_rank"], r["roll_no"],
                r["name"], r["branch"], r["cgpa"], r["backlogs"],
                f"{r['skills_matched']}/{r['skills_required']}", seated, status,
            ])

        safe_slug = "".join(ch.lower() if ch.isalnum() else "_" for ch in op["org_name"]).strip("_")
        filename = f"shortlist_{safe_slug}_{op['kind'].lower()}.csv"
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    finally:
        conn.close()


@router.get("/export/csv")
def export_allocations_csv(
    kind: str = Query("ALL", pattern="^(ALL|PLACEMENT|INTERNSHIP|PROJECT)$"),
    algorithm: str = Query(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    ),
):
    """Stream allocation results as a downloadable CSV file."""
    conn = get_connection(read_only=True)
    try:
        q = """
        SELECT s.roll_no, s.name, s.branch, s.cgpa, s.backlogs,
               d.kind, o.org_name, o.title, d.pref_rank,
               COALESCE(d.offer_status, 'PENDING') AS offer_status,
               CASE WHEN d.is_manual_override = 1 THEN 'Yes' ELSE 'No' END AS manual_override
        FROM v_allocation_detail d
        JOIN student s ON s.student_id = d.student_id
        JOIN opening o ON o.opening_id = d.opening_id
        WHERE d.algorithm = ?
        """
        params: list[str] = [algorithm]
        if kind != "ALL":
            q += " AND d.kind = ?"
            params.append(kind)
        q += " ORDER BY d.kind, o.org_name, s.roll_no"

        rows = conn.execute(q, params).fetchall()
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "Roll No", "Student Name", "Branch", "CGPA", "Backlogs",
            "Category", "Organization / Guide", "Title / Role", "Preference Rank", "Offer Status", "Manual Override",
        ])
        for r in rows:
            writer.writerow(list(r))

        filename = f"allociq_{kind.lower()}_{algorithm}.csv"
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    finally:
        conn.close()


@router.get("/export/report-data")
def get_export_report_data(
    algorithm: str = Query(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    ),
):
    """Return structured executive report payload for Export CSV & PDF-style printable view."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        inst_row = dict(conn.execute("SELECT * FROM institution_config WHERE institution_id = 1").fetchone())
        total_students = conn.execute("SELECT COUNT(*) FROM student").fetchone()[0]
        total_openings = conn.execute("SELECT COUNT(*) FROM opening").fetchone()[0]
        total_seats = conn.execute("SELECT COALESCE(SUM(capacity), 0) FROM opening").fetchone()[0]

        allocations = [
            dict(r)
            for r in conn.execute(
                """
                SELECT d.run_id, s.student_id, s.roll_no, s.name, s.branch, s.cgpa, d.kind,
                       o.opening_id, o.org_name, o.title, d.pref_rank, d.is_manual_override,
                       COALESCE(d.offer_status, 'PENDING') AS offer_status
                FROM v_allocation_detail d
                JOIN student s ON s.student_id = d.student_id
                JOIN opening o ON o.opening_id = d.opening_id
                WHERE d.algorithm = ?
                ORDER BY d.kind, o.org_name, s.roll_no
                """,
                (algorithm,),
            ).fetchall()
        ]

        offer_summary = {"PENDING": 0, "ACCEPTED": 0, "DECLINED": 0, "HOLD": 0}
        for a in allocations:
            st = a.get("offer_status") or "PENDING"
            offer_summary[st] = offer_summary.get(st, 0) + 1

        comparison = [
            dict(r)
            for r in conn.execute("SELECT * FROM v_algo_comparison").fetchall()
        ]

        branch_stats = []
        for k in KINDS:
            run_row = conn.execute(
                "SELECT run_id, matched FROM v_latest_algo_run WHERE kind = ? AND algorithm = ?",
                (k, algorithm),
            ).fetchone()
            rid = run_row["run_id"] if run_row else -1
            rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT s.branch, COUNT(*) AS students,
                           SUM(CASE WHEN a.student_id IS NOT NULL THEN 1 ELSE 0 END) AS placed,
                           ROUND(100.0 * SUM(CASE WHEN a.student_id IS NOT NULL THEN 1 ELSE 0 END) / COUNT(*), 1) AS placed_pct
                    FROM student s
                    LEFT JOIN allocation a ON a.student_id = s.student_id AND a.run_id = ?
                    GROUP BY s.branch
                    ORDER BY s.branch
                    """,
                    (rid,),
                ).fetchall()
            ]
            branch_stats.append({"kind": k, "matched": run_row["matched"] if run_row else 0, "branches": rows})

        openings_list = [
            dict(r)
            for r in conn.execute("SELECT opening_id, org_name, kind, capacity FROM opening ORDER BY kind, org_name").fetchall()
        ]

        return {
            "algorithm": algorithm,
            "institution": inst_row,
            "offer_summary": offer_summary,
            "openings": openings_list,
            "summary": {
                "total_students": total_students,
                "total_openings": total_openings,
                "total_seats": total_seats,
                "total_allocations_in_view": len(allocations),
            },
            "comparison": comparison,
            "branch_stats": branch_stats,
            "allocations": allocations,
        }
    finally:
        conn.close()
