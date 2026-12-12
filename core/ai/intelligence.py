"""Pipeline Intelligence engine: root-cause diagnostics, bottleneck detection, and what-if simulations."""
from __future__ import annotations

import os
import sqlite3
from typing import Any

import httpx

from core.algorithms.evaluator import evaluate, run_algorithm
from core.algorithms.flow_net import Edge, Instance
from core.config import GEMINI_CHAT_MODEL, GEMINI_PRO_MODEL, OPENAI_CHAT_MODEL


def compute_pipeline_intelligence(conn: sqlite3.Connection, kind: str = "PLACEMENT") -> dict[str, Any]:
    """Compute structural diagnostics, unplaced root causes, underfill bottlenecks, and policy what-ifs."""
    students = conn.execute(
        "SELECT student_id, roll_no, name, branch, cgpa, cgpa_imputed, backlogs FROM student ORDER BY student_id"
    ).fetchall()
    openings = conn.execute(
        """
        SELECT opening_id, org_name, kind, title, domain, logo_url, brand_color,
               package_display, location, capacity, min_cgpa, max_backlogs
        FROM opening WHERE kind = ? ORDER BY opening_id
        """,
        (kind,),
    ).fetchall()

    # Mappings for skills & branches
    student_skills: dict[int, set[int]] = {}
    student_skill_names: dict[int, list[str]] = {}
    for r in conn.execute(
        """
        SELECT ss.student_id, ss.skill_id, sk.skill_name
        FROM student_skill ss
        JOIN skill sk ON sk.skill_id = ss.skill_id
        """
    ).fetchall():
        sid = int(r["student_id"])
        student_skills.setdefault(sid, set()).add(int(r["skill_id"]))
        student_skill_names.setdefault(sid, []).append(r["skill_name"])

    opening_skills: dict[int, set[int]] = {}
    for r in conn.execute("SELECT opening_id, skill_id FROM opening_skill").fetchall():
        opening_skills.setdefault(int(r["opening_id"]), set()).add(int(r["skill_id"]))

    opening_branches: dict[int, set[str]] = {}
    for r in conn.execute("SELECT opening_id, branch FROM opening_branch").fetchall():
        opening_branches.setdefault(int(r["opening_id"]), set()).add(r["branch"])

    prefs_by_student: dict[int, list[tuple[int, int]]] = {}
    prefs_by_opening: dict[int, list[tuple[int, int]]] = {}
    for r in conn.execute(
        """
        SELECT p.student_id, p.opening_id, p.rank
        FROM preference p
        JOIN opening o ON o.opening_id = p.opening_id
        WHERE o.kind = ?
        ORDER BY p.student_id, p.rank
        """,
        (kind,),
    ).fetchall():
        sid, oid, rk = int(r["student_id"]), int(r["opening_id"]), int(r["rank"])
        prefs_by_student.setdefault(sid, []).append((oid, rk))
        prefs_by_opening.setdefault(oid, []).append((sid, rk))

    student_map = {int(s["student_id"]): dict(s) for s in students}
    opening_map = {int(o["opening_id"]): dict(o) for o in openings}

    # Latest allocations for MinCostMaxFlow, Greedy, GaleShapley
    alloc_by_alg: dict[str, dict[int, int]] = {}
    for alg in ("MinCostMaxFlow", "Greedy", "GaleShapley"):
        rows = conn.execute(
            "SELECT student_id, opening_id FROM v_allocation_detail WHERE kind = ? AND algorithm = ?",
            (kind, alg),
        ).fetchall()
        alloc_by_alg[alg] = {int(r["student_id"]): int(r["opening_id"]) for r in rows}

    mcmf_alloc = alloc_by_alg["MinCostMaxFlow"]
    greedy_alloc = alloc_by_alg["Greedy"]
    gs_alloc = alloc_by_alg["GaleShapley"]

    # Current valid bipartite candidate edges
    valid_edges_rows = conn.execute(
        "SELECT student_id, opening_id, pref_rank, cgpa, skills_matched, skills_required, score "
        "FROM v_candidate_edges WHERE kind = ?",
        (kind,),
    ).fetchall()
    valid_edge_pairs = {(int(r["student_id"]), int(r["opening_id"])) for r in valid_edges_rows}
    valid_count_by_student: dict[int, int] = {}
    valid_count_by_opening: dict[int, int] = {}
    for sid, oid in valid_edge_pairs:
        valid_count_by_student[sid] = valid_count_by_student.get(sid, 0) + 1
        valid_count_by_opening[oid] = valid_count_by_opening.get(oid, 0) + 1

    # Helper to evaluate failure reasons between student s and opening o
    def failure_flags(sid: int, oid: int) -> list[str]:
        s = student_map[sid]
        o = opening_map[oid]
        reasons: list[str] = []
        if s["cgpa"] < o["min_cgpa"]:
            reasons.append("CGPA Cutoff")
        if s["backlogs"] > o["max_backlogs"]:
            reasons.append("Backlog Limit")
        if s["branch"] not in opening_branches.get(oid, set()):
            reasons.append("Branch Restriction")
        req = opening_skills.get(oid, set())
        matched = student_skills.get(sid, set()) & req
        if not matched:
            reasons.append("Skill Gap")
        return reasons

    # ---- 1. Root-Cause Diagnosis for Unplaced Students ----
    root_cause_counts = {
        "Capacity Constrained": 0,
        "CGPA Cutoff": 0,
        "Skill Gap": 0,
        "Branch Restriction": 0,
        "Backlog Limit": 0,
        "No Preferences Submitted": 0,
    }
    unplaced_profiles: list[dict[str, Any]] = []
    for s in students:
        sid = int(s["student_id"])
        if sid in mcmf_alloc:
            continue
        el_cnt = valid_count_by_student.get(sid, 0)
        st_prefs = prefs_by_student.get(sid, [])
        if el_cnt > 0:
            blocker = "Capacity Constrained"
        elif not st_prefs:
            blocker = "No Preferences Submitted"
        else:
            reason_tally: dict[str, int] = {}
            for oid, _ in st_prefs:
                for flag in failure_flags(sid, oid):
                    reason_tally[flag] = reason_tally.get(flag, 0) + 1
            blocker = max(reason_tally.items(), key=lambda x: x[1])[0] if reason_tally else "Capacity Constrained"
        root_cause_counts[blocker] = root_cause_counts.get(blocker, 0) + 1
        unplaced_profiles.append({
            "student_id": sid,
            "roll_no": s["roll_no"],
            "name": s["name"],
            "branch": s["branch"],
            "cgpa": s["cgpa"],
            "backlogs": s["backlogs"],
            "eligible_edges": el_cnt,
            "preferred_count": len(st_prefs),
            "primary_blocker": blocker,
            "skills": sorted(student_skill_names.get(sid, [])),
        })

    unplaced_profiles.sort(key=lambda x: (-x["cgpa"], x["roll_no"]))

    # ---- 2. Underfilled Opening Bottlenecks ----
    filled_by_opening: dict[int, int] = {}
    for oid in mcmf_alloc.values():
        filled_by_opening[oid] = filled_by_opening.get(oid, 0) + 1

    underfilled_openings: list[dict[str, Any]] = []
    for o in openings:
        oid = int(o["opening_id"])
        filled = filled_by_opening.get(oid, 0)
        cap = int(o["capacity"])
        vacant = cap - filled
        if vacant <= 0:
            continue

        pref_list = prefs_by_opening.get(oid, [])
        blocked_cgpa = 0
        blocked_backlogs = 0
        blocked_branch = 0
        blocked_skill = 0
        for sid, _ in pref_list:
            if (sid, oid) in valid_edge_pairs:
                continue
            flags = failure_flags(sid, oid)
            if "CGPA Cutoff" in flags:
                blocked_cgpa += 1
            if "Backlog Limit" in flags:
                blocked_backlogs += 1
            if "Branch Restriction" in flags:
                blocked_branch += 1
            if "Skill Gap" in flags:
                blocked_skill += 1

        blockers = [
            ("CGPA Cutoff", blocked_cgpa),
            ("Skill Gap", blocked_skill),
            ("Branch Restriction", blocked_branch),
            ("Backlog Limit", blocked_backlogs),
        ]
        top_blocker, top_cnt = max(blockers, key=lambda x: x[1])
        dominant = top_blocker if top_cnt > 0 else "Low Applicant Demand"

        underfilled_openings.append({
            "opening_id": oid,
            "org_name": o["org_name"],
            "title": o["title"],
            "logo_url": o["logo_url"],
            "brand_color": o["brand_color"],
            "capacity": cap,
            "filled": filled,
            "vacant": vacant,
            "min_cgpa": o["min_cgpa"],
            "max_backlogs": o["max_backlogs"],
            "preferred_applicants": len(pref_list),
            "eligible_applicants": valid_count_by_opening.get(oid, 0),
            "blocked_by_cgpa": blocked_cgpa,
            "blocked_by_skill": blocked_skill,
            "blocked_by_branch": blocked_branch,
            "blocked_by_backlogs": blocked_backlogs,
            "dominant_bottleneck": dominant,
        })

    underfilled_openings.sort(key=lambda x: (-x["vacant"], -x["blocked_by_cgpa"]))

    # ---- 3. Real Counterfactual "What-If" Policy Simulations ----
    def _build_and_solve(
        cgpa_delta: float = 0.0,
        open_branches_on_vacant: bool = False,
        relax_skills_on_vacant: bool = False,
        extra_cap_oids: set[int] | None = None,
    ) -> tuple[int, float | None, int]:
        cap_map = {
            int(o["opening_id"]): int(o["capacity"]) + (1 if (extra_cap_oids and int(o["opening_id"]) in extra_cap_oids) else 0)
            for o in openings
        }
        vacant_oids = {u["opening_id"] for u in underfilled_openings}
        sim_edges: list[Edge] = []
        for sid, s in student_map.items():
            st_sk = student_skills.get(sid, set())
            for oid, rk in prefs_by_student.get(sid, []):
                o = opening_map[oid]
                eff_min_cgpa = max(0.0, o["min_cgpa"] - (cgpa_delta if oid in vacant_oids else 0.0))
                if s["cgpa"] < eff_min_cgpa:
                    continue
                if s["backlogs"] > o["max_backlogs"]:
                    continue
                br_ok = (s["branch"] in opening_branches.get(oid, set())) or (
                    open_branches_on_vacant and oid in vacant_oids
                )
                if not br_ok:
                    continue
                req_sk = opening_skills.get(oid, set())
                matched_cnt = len(st_sk & req_sk)
                if matched_cnt == 0 and not (relax_skills_on_vacant and oid in vacant_oids):
                    continue
                eff_matched = max(matched_cnt, 1 if (relax_skills_on_vacant and oid in vacant_oids) else 0)
                score = int(round(50.0 * eff_matched / max(len(req_sk), 1) + 5.0 * s["cgpa"]))
                sim_edges.append(Edge(sid=sid, oid=oid, rank=rk, score=score, cgpa=float(s["cgpa"])))

        inst = Instance(kind=kind, capacity=cap_map, edges=sim_edges)
        assign, _, _ = run_algorithm(inst, "MinCostMaxFlow")
        metrics = evaluate(inst, assign)
        return metrics["matched"], metrics["avg_rank"], len(sim_edges)

    base_cap = {int(o["opening_id"]): int(o["capacity"]) for o in openings}
    base_edges = [
        Edge(
            sid=int(r["student_id"]),
            oid=int(r["opening_id"]),
            rank=int(r["pref_rank"]),
            score=int(r["score"]),
            cgpa=float(r["cgpa"]),
        )
        for r in valid_edges_rows
    ]
    base_inst = Instance(kind=kind, capacity=base_cap, edges=base_edges)
    base_metrics = evaluate(base_inst, mcmf_alloc)
    base_matched = base_metrics["matched"]

    # Top 5 oversubscribed full openings
    oversubscribed_oids = {
        int(o["opening_id"])
        for o in sorted(
            [op for op in openings if filled_by_opening.get(int(op["opening_id"]), 0) >= int(op["capacity"])],
            key=lambda op: valid_count_by_opening.get(int(op["opening_id"]), 0) / max(int(op["capacity"]), 1),
            reverse=True,
        )[:5]
    }

    sim_specs = [
        (
            "relax_cgpa_025",
            "Relax Min CGPA (-0.25) on Underfilled Roles",
            "Lowers CGPA cutoff by 0.25 exclusively on openings with vacant seats.",
            {"cgpa_delta": 0.25},
        ),
        (
            "open_branches_vacant",
            "Expand Allowed Branches on Vacant Openings",
            "Permits preferred students from adjacent branches where seats remain empty.",
            {"open_branches_on_vacant": True},
        ),
        (
            "bridge_skill_training",
            "Skill Bridge Bootcamp on Underfilled Openings",
            "Assumes 1-skill bridge upskilling for CGPA & branch-eligible applicants.",
            {"relax_skills_on_vacant": True},
        ),
        (
            "expand_top5_capacity",
            "Add +1 Seat to Top 5 Competitive Openings",
            "Tests marginal placement gain from negotiating 5 extra high-demand seats.",
            {"extra_cap_oids": oversubscribed_oids},
        ),
    ]

    simulations: list[dict[str, Any]] = []
    for sim_id, label, desc, kwargs in sim_specs:
        new_matched, new_rank, sim_edge_cnt = _build_and_solve(**kwargs)
        simulations.append({
            "id": sim_id,
            "label": label,
            "description": desc,
            "baseline_matched": base_matched,
            "simulated_matched": new_matched,
            "delta_seats": new_matched - base_matched,
            "baseline_avg_rank": base_metrics["avg_rank"],
            "simulated_avg_rank": round(new_rank, 2) if new_rank is not None else None,
            "simulated_edges": sim_edge_cnt,
        })
    simulations.sort(key=lambda x: (-x["delta_seats"], x["label"]))

    # ---- 4. Overall Graph, Solver & ETL Integrity Metrics ----
    total_pref_cnt = sum(len(v) for v in prefs_by_student.values())
    total_seats = sum(int(o["capacity"]) for o in openings)
    possible_pairs = max(len(students) * len(openings), 1)
    edge_cnt = len(valid_edges_rows)

    dql_total = conn.execute("SELECT COUNT(*) FROM data_quality_log").fetchone()[0]
    imputed_cnt = conn.execute("SELECT COUNT(*) FROM student WHERE cgpa_imputed = 1").fetchone()[0]
    unresolved_pref_cnt = conn.execute(
        "SELECT COUNT(*) FROM data_quality_log WHERE issue = 'unresolved_preference'"
    ).fetchone()[0]

    mcmf_run = conn.execute(
        "SELECT matched, avg_rank, top_choice, blocking_pairs FROM v_latest_algo_run WHERE kind = ? AND algorithm = 'MinCostMaxFlow'",
        (kind,),
    ).fetchone()
    greedy_run = conn.execute(
        "SELECT matched, blocking_pairs FROM v_latest_algo_run WHERE kind = ? AND algorithm = 'Greedy'",
        (kind,),
    ).fetchone()
    gs_run = conn.execute(
        "SELECT matched, blocking_pairs FROM v_latest_algo_run WHERE kind = ? AND algorithm = 'GaleShapley'",
        (kind,),
    ).fetchone()

    reroute_gain = (mcmf_run["matched"] - greedy_run["matched"]) if (mcmf_run and greedy_run) else 0
    stability_tax = (mcmf_run["matched"] - gs_run["matched"]) if (mcmf_run and gs_run) else 0

    return {
        "kind": kind,
        "overview": {
            "total_students": len(students),
            "kind_openings": len(openings),
            "kind_seats": total_seats,
            "placed_mcmf": len(mcmf_alloc),
            "unplaced_mcmf": len(students) - len(mcmf_alloc),
            "vacant_seats": max(total_seats - len(mcmf_alloc), 0),
            "total_preferences": total_pref_cnt,
            "eligible_edges": edge_cnt,
            "preference_survival_pct": round(100.0 * edge_cnt / max(total_pref_cnt, 1), 1),
            "graph_density_pct": round(100.0 * edge_cnt / possible_pairs, 2),
            "reroute_gain_vs_greedy": reroute_gain,
            "stability_tax_vs_gs": stability_tax,
            "mcmf_blocking_pairs": mcmf_run["blocking_pairs"] if mcmf_run else 0,
            "greedy_matched": len(greedy_alloc),
            "gale_shapley_matched": len(gs_alloc),
            "etl_repairs_total": dql_total,
            "cgpa_imputed_students": imputed_cnt,
            "unresolved_preferences": unresolved_pref_cnt,
        },
        "root_cause_breakdown": [
            {"cause": k, "count": v}
            for k, v in sorted(root_cause_counts.items(), key=lambda x: -x[1])
            if v > 0
        ],
        "top_unplaced_high_cgpa": unplaced_profiles[:10],
        "underfilled_openings": underfilled_openings,
        "what_if_simulations": simulations,
    }


def _deterministic_briefing(diag: dict[str, Any]) -> str:
    ov = diag["overview"]
    kind = diag["kind"].title()
    best_sim = diag["what_if_simulations"][0] if diag["what_if_simulations"] else None
    top_under = diag["underfilled_openings"][0] if diag["underfilled_openings"] else None
    causes = ", ".join(f"{c['cause']} ({c['count']})" for c in diag["root_cause_breakdown"][:3])

    lines = [
        f"1. Structural Throughput ({kind}): {ov['placed_mcmf']} of {ov['total_students']} students are seated across "
        f"{ov['kind_openings']} openings ({ov['kind_seats']} seats, leaving {ov['vacant_seats']} vacant seats). "
        f"{ov['preference_survival_pct']}% of submitted student preferences survive CGPA, backlog, branch, and skill eligibility checks.",
        f"2. Root-Cause Bottlenecks: Unplaced students ({ov['unplaced_mcmf']}) stem primarily from {causes or 'seat scarcity'}. "
        + (
            f"Largest vacant-seat bottleneck is {top_under['org_name']} ({top_under['filled']}/{top_under['capacity']} filled, "
            f"dominant blocker: {top_under['dominant_bottleneck']})."
            if top_under
            else "All openings are operating at full seat capacity."
        ),
        (
            f"3. Highest-Leverage Intervention & Solver Trade-off: '{best_sim['label']}' unlocks "
            f"+{best_sim['delta_seats']} additional seats ({best_sim['baseline_matched']} -> {best_sim['simulated_matched']}) under Min-Cost Max-Flow. "
            f"Note that Max-Flow seats +{ov['reroute_gain_vs_greedy']} more students than Greedy, while Gale-Shapley trades "
            f"{ov['stability_tax_vs_gs']} seats to eliminate all {ov['mcmf_blocking_pairs']} blocking pairs."
            if best_sim
            else ""
        ),
    ]
    return "\n\n".join(line for line in lines if line)


def generate_intelligence_briefing(
    conn: sqlite3.Connection,
    kind: str = "PLACEMENT",
    provider: str = "auto",
) -> dict[str, Any]:
    """Generate a grounded LLM (Gemini / OpenAI) executive placement briefing from live Pipeline Intelligence."""
    diag = compute_pipeline_intelligence(conn, kind=kind)
    prompt = (
        "You are a senior placement operations & algorithms analyst for AllocIQ.\n"
        "Using ONLY the verified telemetry below (do not invent any numbers, student names, or companies), write a crisp "
        "3-section executive briefing in plain, concise enterprise prose (no markdown fluff, no emojis):\n"
        "1) Pipeline Bottlenecks & Unplaced Root Causes\n"
        "2) Highest-ROI Policy Intervention (citing the exact What-If simulation deltas)\n"
        "3) Algorithmic & Data Integrity Note (Greedy vs MinCostMaxFlow vs Gale-Shapley + ETL log highlights)\n\n"
        f"TELEMETRY JSON:\n{diag}"
    )

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()

    provider_used = "deterministic-analyzer"
    model_used = "sql-flow-rules"
    summary_text: str | None = None
    fallback_note: str | None = None

    if provider in ("auto", "gemini") and gemini_key:
        for gm in (GEMINI_CHAT_MODEL, GEMINI_PRO_MODEL):
            try:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{gm}:generateContent"
                with httpx.Client(timeout=20.0) as client:
                    resp = client.post(
                        url,
                        params={"key": gemini_key},
                        json={
                            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 650},
                        },
                    )
                if resp.status_code == 200:
                    parts = resp.json()["candidates"][0]["content"]["parts"]
                    text = "".join(p.get("text", "") for p in parts).strip()
                    if text:
                        summary_text = text
                        provider_used = "gemini"
                        model_used = gm
                        break
                fallback_note = f"Gemini HTTP {resp.status_code}"
            except Exception as exc:
                fallback_note = f"Gemini error: {exc}"

    if summary_text is None and provider in ("auto", "openai") and openai_key:
        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {openai_key}"},
                    json={
                        "model": OPENAI_CHAT_MODEL,
                        "messages": [{"role": "user", "content": prompt}],
                        "temperature": 0.2,
                        "max_tokens": 650,
                    },
                )
            if resp.status_code == 200:
                summary_text = resp.json()["choices"][0]["message"]["content"].strip()
                provider_used = "openai"
                model_used = OPENAI_CHAT_MODEL
            else:
                fallback_note = f"OpenAI HTTP {resp.status_code}"
        except Exception as exc:
            fallback_note = f"OpenAI error: {exc}"

    if summary_text is None:
        summary_text = _deterministic_briefing(diag)

    return {
        "kind": kind,
        "provider_used": provider_used,
        "model_used": model_used,
        "fallback_note": fallback_note if provider_used == "deterministic-analyzer" else None,
        "briefing": summary_text,
        "diagnostics": diag,
    }
