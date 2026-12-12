"""Validation, blocking-pair evaluation, and unified runner for all 6 algorithms."""
import time
from typing import Any

from core.algorithms.flow_net import Instance, build_network, extract
from core.algorithms.solvers import (
    dinic,
    edmonds_karp,
    ford_fulkerson,
    gale_shapley,
    greedy,
    min_cost_max_flow,
)

ALGORITHMS: list[str] = [
    "Greedy",
    "FordFulkerson",
    "EdmondsKarp",
    "Dinic",
    "MinCostMaxFlow",
    "GaleShapley",
]

FLOW_ALGORITHMS: dict[str, Any] = {
    "FordFulkerson": ford_fulkerson,
    "EdmondsKarp": edmonds_karp,
    "Dinic": dinic,
    "MinCostMaxFlow": min_cost_max_flow,
}


def blocking_pairs(inst: Instance, assign: dict[int, int]) -> int:
    """Count blocking pairs (s, o) where s prefers o over current seat and o wants s or has spare capacity."""
    load: dict[int, int] = {}
    worst: dict[int, tuple[int, float, int]] = {}
    for sid, oid in assign.items():
        load[oid] = load.get(oid, 0) + 1
        k = inst.key[(sid, oid)]
        if oid not in worst or k > worst[oid]:
            worst[oid] = k

    count = 0
    for e in inst.edges:
        current_oid = assign.get(e.sid)
        if current_oid == e.oid:
            continue
        if current_oid is not None and inst.rank[(e.sid, current_oid)] <= e.rank:
            continue
        if load.get(e.oid, 0) < inst.capacity[e.oid] or inst.key[(e.sid, e.oid)] < worst[e.oid]:
            count += 1
    return count


def validate(inst: Instance, assign: dict[int, int]) -> None:
    """Assert eligibility, preference validity, single-seat per student, and opening capacity bounds."""
    load: dict[int, int] = {}
    for sid, oid in assign.items():
        if (sid, oid) not in inst.rank:
            raise AssertionError(f"Student {sid} is not eligible/preferring opening {oid}")
        load[oid] = load.get(oid, 0) + 1
        if load[oid] > inst.capacity[oid]:
            raise AssertionError(f"Opening {oid} exceeded capacity ({load[oid]} > {inst.capacity[oid]})")


def evaluate(inst: Instance, assign: dict[int, int]) -> dict[str, Any]:
    """Compute quality metrics for a validated assignment."""
    ranks = [inst.rank[(sid, oid)] for sid, oid in assign.items()]
    return {
        "matched": len(assign),
        "avg_rank": round(sum(ranks) / len(ranks), 4) if ranks else None,
        "top_choice": sum(1 for r in ranks if r == 1),
        "blocking_pairs": blocking_pairs(inst, assign),
    }


def run_algorithm(inst: Instance, name: str) -> tuple[dict[int, int], float, int | None]:
    """Run one algorithm on inst and return (assignment_map, runtime_ms, augmentations)."""
    if name not in ALGORITHMS:
        raise ValueError(f"Unknown algorithm {name!r}; expected one of {ALGORITHMS}")

    t0 = time.perf_counter()
    augmentations: int | None = None
    if name == "Greedy":
        assign = greedy(inst)
    elif name == "GaleShapley":
        assign = gale_shapley(inst)
    else:
        net, s, t, meta, _ = build_network(inst, with_cost=(name == "MinCostMaxFlow"))
        FLOW_ALGORITHMS[name](net, s, t)
        assign = extract(net, meta)
        augmentations = net.augmentations
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    validate(inst, assign)
    return assign, elapsed_ms, augmentations
