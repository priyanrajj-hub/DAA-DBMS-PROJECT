"""Matching Lab, Ford-Fulkerson step-by-step tracer, Compare analytics, and Benchmark routes."""
import json
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request

from api.schemas import RunAlgorithmRequest
from core.algorithms.benchmark import run_benchmark
from core.algorithms.evaluator import ALGORITHMS, evaluate, run_algorithm
from core.algorithms.solvers import ford_fulkerson_trace
from core.auth import authorize_core_endpoint
from core.config import IS_VERCEL, KINDS, RESULTS_DIR
from core.rate_limit import enforce_rate_limit
from db.database import get_connection, load_instance_from_db

router = APIRouter(prefix="/api/matching", tags=["matching"])


def _fetch_graph_payload(conn, kind: str, algorithm: str) -> dict[str, Any]:
    run_row = conn.execute(
        "SELECT * FROM v_latest_algo_run WHERE kind = ? AND algorithm = ?",
        (kind, algorithm),
    ).fetchone()
    run_id = run_row["run_id"] if run_row else None

    alloc_map: dict[int, dict[str, Any]] = {}
    if run_id is not None:
        for r in conn.execute(
            "SELECT student_id, opening_id, is_manual_override FROM allocation WHERE run_id = ?",
            (run_id,),
        ).fetchall():
            alloc_map[r["student_id"]] = {
                "opening_id": r["opening_id"],
                "is_manual_override": bool(r["is_manual_override"]),
            }

    edge_rows = conn.execute(
        """
        SELECT e.student_id, e.opening_id, e.pref_rank, e.score, e.cgpa, e.skills_matched, e.skills_required
        FROM v_candidate_edges e
        WHERE e.kind = ?
        ORDER BY e.student_id, e.pref_rank
        """,
        (kind,),
    ).fetchall()

    edges: list[dict[str, Any]] = []
    student_edge_counts: dict[int, int] = {}
    opening_applicants: dict[int, int] = {}
    for r in edge_rows:
        sid = r["student_id"]
        oid = r["opening_id"]
        student_edge_counts[sid] = student_edge_counts.get(sid, 0) + 1
        opening_applicants[oid] = opening_applicants.get(oid, 0) + 1
        matched_info = alloc_map.get(sid)
        edges.append({
            "student_id": sid,
            "opening_id": oid,
            "pref_rank": r["pref_rank"],
            "score": r["score"],
            "skills_matched": r["skills_matched"],
            "skills_required": r["skills_required"],
            "is_matched": bool(matched_info and matched_info["opening_id"] == oid),
        })

    # Include any manual override edges that weren't originally in v_candidate_edges.
    existing_pairs = {(e["student_id"], e["opening_id"]) for e in edges}
    for sid, info in alloc_map.items():
        if (sid, info["opening_id"]) not in existing_pairs:
            edges.append({
                "student_id": sid,
                "opening_id": info["opening_id"],
                "pref_rank": None,
                "score": 0,
                "skills_matched": 0,
                "skills_required": 0,
                "is_matched": True,
                "is_manual_override": True,
            })

    students = []
    for r in conn.execute("SELECT student_id, roll_no, name, branch, cgpa, backlogs FROM student ORDER BY student_id").fetchall():
        sid = r["student_id"]
        alloc = alloc_map.get(sid)
        students.append({
            "student_id": sid,
            "roll_no": r["roll_no"],
            "name": r["name"],
            "branch": r["branch"],
            "cgpa": r["cgpa"],
            "backlogs": r["backlogs"],
            "eligible_edges": student_edge_counts.get(sid, 0),
            "matched_opening_id": alloc["opening_id"] if alloc else None,
            "is_manual_override": alloc["is_manual_override"] if alloc else False,
        })

    opening_loads: dict[int, int] = {}
    for info in alloc_map.values():
        oid = info["opening_id"]
        opening_loads[oid] = opening_loads.get(oid, 0) + 1

    openings = []
    for r in conn.execute(
        """
        SELECT opening_id, org_name, kind, title, domain, logo_url, brand_color,
               package_display, location, capacity, min_cgpa, max_backlogs
        FROM opening WHERE kind = ? ORDER BY opening_id
        """,
        (kind,),
    ).fetchall():
        oid = r["opening_id"]
        openings.append({
            "opening_id": oid,
            "org_name": r["org_name"],
            "kind": r["kind"],
            "title": r["title"],
            "domain": r["domain"],
            "logo_url": r["logo_url"],
            "brand_color": r["brand_color"],
            "package_display": r["package_display"],
            "location": r["location"],
            "capacity": r["capacity"],
            "filled": opening_loads.get(oid, 0),
            "min_cgpa": r["min_cgpa"],
            "max_backlogs": r["max_backlogs"],
            "applicants": opening_applicants.get(oid, 0),
        })

    return {
        "kind": kind,
        "algorithm": algorithm,
        "run": dict(run_row) if run_row else None,
        "students": students,
        "openings": openings,
        "edges": edges,
    }


@router.get("/graph")
def get_matching_graph(
    kind: str = Query("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$"),
    algorithm: str = Query(
        "MinCostMaxFlow",
        pattern="^(Greedy|FordFulkerson|EdmondsKarp|Dinic|MinCostMaxFlow|GaleShapley)$",
    ),
):
    """Return bipartite graph nodes, candidate edges, capacities, and matched allocations."""
    conn = get_connection()
    try:
        return _fetch_graph_payload(conn, kind, algorithm)
    finally:
        conn.close()


@router.post("/run")
def run_matching_algorithm(payload: RunAlgorithmRequest, request: Request):
    """Execute the requested algorithm on the selected category, persist results, and return the updated graph."""
    conn = get_connection()
    try:
        actor = authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        enforce_rate_limit(actor, "matching_run", limit=30, window_seconds=3600)
        inst = load_instance_from_db(conn, payload.kind)
        assign, runtime_ms, aug = run_algorithm(inst, payload.algorithm)
        metrics = evaluate(inst, assign)
        cur = conn.execute(
            """
            INSERT INTO algo_run(algorithm, kind, matched, avg_rank, top_choice, blocking_pairs, runtime_ms, augmentations)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                payload.algorithm,
                payload.kind,
                metrics["matched"],
                metrics["avg_rank"],
                metrics["top_choice"],
                metrics["blocking_pairs"],
                round(runtime_ms, 4),
                aug,
            ),
        )
        run_id = int(cur.lastrowid)
        conn.executemany(
            "INSERT INTO allocation(run_id, student_id, opening_id, is_manual_override) VALUES (?, ?, ?, 0)",
            [(run_id, sid, oid) for sid, oid in assign.items()],
        )
        conn.commit()
        return _fetch_graph_payload(conn, payload.kind, payload.algorithm)
    finally:
        conn.close()


@router.get("/trace")
def get_ford_fulkerson_trace(
    kind: str = Query("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$"),
):
    """Compute step-by-step Ford-Fulkerson augmenting path trace with residual edges and re-routing callouts."""
    conn = get_connection()
    try:
        inst = load_instance_from_db(conn, kind)
        student_labels = {
            r["student_id"]: {"roll_no": r["roll_no"], "name": r["name"], "cgpa": r["cgpa"], "branch": r["branch"]}
            for r in conn.execute("SELECT student_id, roll_no, name, cgpa, branch FROM student").fetchall()
        }
        opening_labels = {
            r["opening_id"]: {"org_name": r["org_name"], "capacity": r["capacity"]}
            for r in conn.execute("SELECT opening_id, org_name, capacity FROM opening WHERE kind = ?", (kind,)).fetchall()
        }
        trace = ford_fulkerson_trace(inst)

        # Enrich step descriptions with human-readable student & organization names.
        for step in trace["steps"]:
            if step["step"] == 0:
                continue
            rerouted = step["rerouted_students"]
            placed = step["newly_placed_students"]
            for rr in rerouted:
                st = student_labels.get(rr["student_id"], {})
                rr["roll_no"] = st.get("roll_no", str(rr["student_id"]))
                rr["student_name"] = st.get("name", f"Student {rr['student_id']}")
                rr["from_org"] = opening_labels.get(rr["from_opening_id"], {}).get("org_name", str(rr["from_opening_id"]))
                rr["to_org"] = opening_labels.get(rr["to_opening_id"], {}).get("org_name", str(rr["to_opening_id"]))

            if rerouted and placed:
                new_st = student_labels.get(placed[0], {})
                new_org = opening_labels.get(step["assign"][str(placed[0])] if str(placed[0]) in step["assign"] else step["assign"][placed[0]], {}).get("org_name", "")
                rr_text = ", ".join(f"{r['student_name']} ({r['from_org']} -> {r['to_org']})" for r in rerouted)
                step["description"] = (
                    f"Path #{step['step']}: Re-routed {rr_text} via backward residual edge to seat "
                    f"{new_st.get('name', placed[0])} at {new_org} (Flow: {step['flow']})."
                )
            elif placed:
                sid = placed[0]
                st = student_labels.get(sid, {})
                oid = step["assign"][sid]
                org = opening_labels.get(oid, {}).get("org_name", str(oid))
                step["description"] = (
                    f"Path #{step['step']}: Direct path seated {st.get('name', sid)} ({st.get('roll_no', '')}) "
                    f"-> {org} (Flow: {step['flow']})."
                )

            # JSON-friendly string keys in assign / opening_loads for TS consumption
            step["assign"] = {str(k): v for k, v in step["assign"].items()}
            step["opening_loads"] = {str(k): v for k, v in step["opening_loads"].items()}

        return {
            "kind": kind,
            "max_flow": trace["max_flow"],
            "total_steps": trace["total_steps"],
            "reroute_steps": trace["reroute_steps"],
            "steps": trace["steps"],
            "student_labels": {str(k): v for k, v in student_labels.items()},
            "opening_labels": {str(k): v for k, v in opening_labels.items()},
        }
    finally:
        conn.close()


def _build_insight(kind: str, rows: list[dict[str, Any]]) -> str:
    by_alg = {r["algorithm"]: r for r in rows}
    greedy_r = by_alg.get("Greedy")
    mcmf_r = by_alg.get("MinCostMaxFlow")
    ff_r = by_alg.get("FordFulkerson")
    gs_r = by_alg.get("GaleShapley")
    dinic_r = by_alg.get("Dinic")

    if not (greedy_r and mcmf_r and gs_r):
        return "Run all algorithms to generate comparative insights across flow optimality, preference satisfaction, and stability."

    diff_seats = mcmf_r["matched"] - greedy_r["matched"]
    pct_gain = (100.0 * diff_seats / greedy_r["matched"]) if greedy_r["matched"] else 0.0
    parts = []
    if diff_seats > 0:
        parts.append(
            f"In {kind.title()}, max-flow algorithms seat {diff_seats} more students (+{pct_gain:.1f}%) than the Greedy baseline "
            f"({mcmf_r['matched']} vs {greedy_r['matched']}), because augmenting paths re-route early choices to unlock blocked seats."
        )
    else:
        parts.append(
            f"In {kind.title()}, both Greedy and max-flow seat {mcmf_r['matched']} students on this dataset."
        )

    if ff_r and ff_r["avg_rank"] is not None and mcmf_r["avg_rank"] is not None:
        parts.append(
            f"Among maximum-cardinality matchings, MinCostMaxFlow improves average preference rank from "
            f"{ff_r['avg_rank']:.2f} (DFS Ford-Fulkerson) down to {mcmf_r['avg_rank']:.2f} "
            f"while securing {mcmf_r['top_choice']} top-1 choices."
        )

    parts.append(
        f"Gale-Shapley eliminates all blocking pairs ({gs_r['blocking_pairs']} vs {mcmf_r['blocking_pairs']} in MinCostMaxFlow) "
        f"for complete stability, trading off {mcmf_r['matched'] - gs_r['matched']} seats compared to maximum flow."
    )
    if dinic_r and ff_r and dinic_r["runtime_ms"] is not None:
        parts.append(
            f"Dinic completes in {dinic_r['runtime_ms']:.3f} ms vs {ff_r['runtime_ms']:.3f} ms for Ford-Fulkerson."
        )
    return " ".join(parts)


@router.get("/compare")
def compare_algorithms(
    kind: str = Query("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$"),
):
    """Return side-by-side metrics for all 6 algorithms on the selected kind plus auto-generated insight."""
    conn = get_connection()
    try:
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM v_algo_comparison WHERE kind = ?", (kind,)
            ).fetchall()
        ]
        # Order consistently if present
        order_idx = {a: i for i, a in enumerate(ALGORITHMS)}
        rows.sort(key=lambda r: order_idx.get(r["algorithm"], 99))

        all_rows = [
            dict(r)
            for r in conn.execute("SELECT * FROM v_algo_comparison").fetchall()
        ]
        all_insights = {
            k: _build_insight(k, [r for r in all_rows if r["kind"] == k])
            for k in KINDS
        }
        return {
            "kind": kind,
            "algorithms": rows,
            "insight": _build_insight(kind, rows),
            "all_categories": all_rows,
            "all_insights": all_insights,
        }
    finally:
        conn.close()


@router.get("/benchmark")
def get_benchmark():
    """Return scalability benchmark results (generating on first call if absent)."""
    json_path = RESULTS_DIR / "benchmark.json"
    if json_path.exists():
        data = json.loads(json_path.read_text(encoding="utf-8"))
        return {"cached": True, "series": data}
    data = run_benchmark(save_results=not IS_VERCEL)
    return {"cached": False, "series": data}


@router.post("/benchmark/run")
def rerun_benchmark(request: Request):
    """Run fresh scalability benchmark across 100..3200 students and persist results."""
    conn = get_connection()
    try:
        actor = authorize_core_endpoint(request, conn, allowed_roles=("admin",))
    finally:
        conn.close()
    enforce_rate_limit(actor, "benchmark_run", limit=5, window_seconds=3600)
    try:
        data = run_benchmark(save_results=not IS_VERCEL)
        return {"cached": False, "series": data}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Benchmark failed: {exc}") from exc
