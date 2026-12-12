"""Dashboard KPIs, opening fill rates, branch placement stats, and unplaced students."""
from fastapi import APIRouter, Query

from core.config import KINDS
from db.database import get_connection

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("")
def get_dashboard(
    kind: str = Query("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$"),
    algorithm: str = Query(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    ),
):
    """Return executive KPIs, fill-rate chart data, branch placement stats, and unplaced students."""
    conn = get_connection()
    try:
        total_students = conn.execute("SELECT COUNT(*) FROM student").fetchone()[0]
        total_openings = conn.execute("SELECT COUNT(*) FROM opening").fetchone()[0]
        total_seats = conn.execute("SELECT COALESCE(SUM(capacity), 0) FROM opening").fetchone()[0]

        run_row = conn.execute(
            "SELECT * FROM v_latest_algo_run WHERE kind = ? AND algorithm = ?",
            (kind, algorithm),
        ).fetchone()
        run_id = run_row["run_id"] if run_row else None

        kind_openings = conn.execute(
            "SELECT COUNT(*) FROM opening WHERE kind = ?", (kind,)
        ).fetchone()[0]
        kind_seats = conn.execute(
            "SELECT COALESCE(SUM(capacity), 0) FROM opening WHERE kind = ?", (kind,)
        ).fetchone()[0]
        placed_count = run_row["matched"] if run_row else 0
        placement_rate = round(100.0 * placed_count / total_students, 1) if total_students else 0.0

        # Summary across all 3 categories for the selected algorithm.
        category_summary = []
        for k in KINDS:
            k_open = conn.execute("SELECT COUNT(*), COALESCE(SUM(capacity), 0) FROM opening WHERE kind = ?", (k,)).fetchone()
            k_run = conn.execute(
                "SELECT matched, avg_rank, top_choice, blocking_pairs FROM v_latest_algo_run WHERE kind = ? AND algorithm = ?",
                (k, algorithm),
            ).fetchone()
            k_matched = k_run["matched"] if k_run else 0
            category_summary.append({
                "kind": k,
                "openings": k_open[0],
                "seats": k_open[1],
                "placed": k_matched,
                "rate_pct": round(100.0 * k_matched / total_students, 1) if total_students else 0.0,
                "avg_rank": round(k_run["avg_rank"], 2) if k_run and k_run["avg_rank"] is not None else None,
                "top_choice": k_run["top_choice"] if k_run else 0,
                "blocking_pairs": k_run["blocking_pairs"] if k_run else 0,
            })

        # Fill-rate per opening in the selected kind + algorithm.
        if run_id is not None:
            fill_rows = conn.execute(
                """
                SELECT o.opening_id, o.org_name, o.kind, o.title, o.domain, o.logo_url, o.brand_color,
                       o.package_display, o.location, o.capacity, o.min_cgpa, o.max_backlogs,
                       COUNT(a.student_id) AS filled,
                       ROUND(100.0 * COUNT(a.student_id) / o.capacity, 1) AS fill_pct
                FROM opening o
                LEFT JOIN allocation a ON a.opening_id = o.opening_id AND a.run_id = ?
                WHERE o.kind = ?
                GROUP BY o.opening_id
                ORDER BY fill_pct DESC, o.capacity DESC, o.org_name
                """,
                (run_id, kind),
            ).fetchall()
        else:
            fill_rows = conn.execute(
                """
                SELECT opening_id, org_name, kind, title, domain, logo_url, brand_color,
                       package_display, location, capacity, min_cgpa, max_backlogs,
                       0 AS filled, 0.0 AS fill_pct
                FROM opening
                WHERE kind = ?
                ORDER BY capacity DESC, org_name
                """,
                (kind,),
            ).fetchall()

        # Branch placement breakdown.
        if run_id is not None:
            branch_rows = conn.execute(
                """
                SELECT s.branch,
                       COUNT(*) AS students,
                       SUM(CASE WHEN a.student_id IS NOT NULL THEN 1 ELSE 0 END) AS placed,
                       SUM(CASE WHEN a.student_id IS NULL THEN 1 ELSE 0 END) AS unplaced,
                       ROUND(100.0 * SUM(CASE WHEN a.student_id IS NOT NULL THEN 1 ELSE 0 END) / COUNT(*), 1) AS placed_pct
                FROM student s
                LEFT JOIN allocation a ON a.student_id = s.student_id AND a.run_id = ?
                GROUP BY s.branch
                ORDER BY placed_pct DESC, s.branch
                """,
                (run_id,),
            ).fetchall()
        else:
            branch_rows = conn.execute(
                """
                SELECT branch, COUNT(*) AS students, 0 AS placed, COUNT(*) AS unplaced, 0.0 AS placed_pct
                FROM student GROUP BY branch ORDER BY branch
                """
            ).fetchall()

        # Unplaced students in selected kind + algorithm.
        if run_id is not None:
            unplaced_rows = conn.execute(
                """
                SELECT s.student_id, s.roll_no, s.name, s.branch, s.cgpa, s.backlogs, s.cgpa_imputed,
                       (SELECT COUNT(*) FROM v_candidate_edges e
                         WHERE e.student_id = s.student_id AND e.kind = ?) AS eligible_edges
                FROM student s
                WHERE NOT EXISTS (
                    SELECT 1 FROM allocation a WHERE a.run_id = ? AND a.student_id = s.student_id
                )
                ORDER BY s.cgpa DESC, s.roll_no
                """,
                (kind, run_id),
            ).fetchall()
        else:
            unplaced_rows = []

        quality_repairs = conn.execute("SELECT COUNT(*) FROM data_quality_log").fetchone()[0]

        return {
            "kind": kind,
            "algorithm": algorithm,
            "run_id": run_id,
            "kpis": {
                "total_students": total_students,
                "total_openings": total_openings,
                "total_seats": total_seats,
                "kind_openings": kind_openings,
                "kind_seats": kind_seats,
                "placed_count": placed_count,
                "placement_rate_pct": placement_rate,
                "seat_utilization_pct": round(100.0 * placed_count / kind_seats, 1) if kind_seats else 0.0,
                "avg_rank": round(run_row["avg_rank"], 2) if run_row and run_row["avg_rank"] is not None else None,
                "top_choice": run_row["top_choice"] if run_row else 0,
                "blocking_pairs": run_row["blocking_pairs"] if run_row else 0,
                "quality_repairs": quality_repairs,
            },
            "category_summary": category_summary,
            "opening_fill_rates": [dict(r) for r in fill_rows],
            "branch_placement": [dict(r) for r in branch_rows],
            "unplaced_students": [dict(r) for r in unplaced_rows],
        }
    finally:
        conn.close()
