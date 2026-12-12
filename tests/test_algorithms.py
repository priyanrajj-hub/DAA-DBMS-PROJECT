"""Correctness & property-based tests for all 6 DAA algorithms and the Ford-Fulkerson step tracer."""
import random

from core.algorithms import (
    Edge,
    Instance,
    blocking_pairs,
    edge_cost,
    ford_fulkerson_trace,
    gale_shapley,
    greedy,
    run_algorithm,
)


def brute_force_max_matching(inst: Instance) -> int:
    """Exact backtracking search over all valid assignments (for tiny test instances)."""
    sids = inst.students

    def dfs(idx: int, load: dict[int, int]) -> int:
        if idx == len(sids):
            return 0
        best = dfs(idx + 1, load)
        for edge in inst.by_student[sids[idx]]:
            oid = edge.oid
            if load.get(oid, 0) < inst.capacity[oid]:
                load[oid] = load.get(oid, 0) + 1
                best = max(best, 1 + dfs(idx + 1, load))
                load[oid] -= 1
        return best

    return dfs(0, {})


def make_tiny_instance(seed: int) -> Instance:
    rng = random.Random(seed)
    n = rng.randint(4, 9)
    m = rng.randint(2, 4)
    edges = []
    for s in range(n):
        chosen = rng.sample(range(m), rng.randint(1, m))
        for rank, o in enumerate(chosen, 1):
            edges.append(Edge(s, o, rank, rng.randint(30, 100), round(rng.uniform(5.0, 10.0), 2)))
    caps = {o: rng.randint(1, 3) for o in range(m)}
    return Instance("TEST", caps, edges)


def test_all_flow_algorithms_match_brute_force_on_200_instances():
    for seed in range(200):
        inst = make_tiny_instance(seed)
        opt = brute_force_max_matching(inst)
        for alg in ("FordFulkerson", "EdmondsKarp", "Dinic", "MinCostMaxFlow"):
            assign, _, _ = run_algorithm(inst, alg)
            assert len(assign) == opt, f"Seed {seed}, {alg}: got {len(assign)} != opt {opt}"


def test_greedy_never_beats_optimal_on_200_instances():
    for seed in range(200):
        inst = make_tiny_instance(seed)
        opt = brute_force_max_matching(inst)
        g_assign = greedy(inst)
        assert len(g_assign) <= opt


def test_gale_shapley_has_zero_blocking_pairs_on_200_instances():
    for seed in range(200):
        inst = make_tiny_instance(seed)
        gs_assign = gale_shapley(inst)
        assert blocking_pairs(inst, gs_assign) == 0


def test_min_cost_max_flow_never_costs_more_than_other_max_flows():
    def total_cost(inst: Instance, assign: dict[int, int]) -> int:
        return sum(
            edge_cost(next(e for e in inst.by_student[s] if e.oid == o))
            for s, o in assign.items()
        )

    for seed in range(120):
        inst = make_tiny_instance(seed)
        mc_assign, _, _ = run_algorithm(inst, "MinCostMaxFlow")
        mc_cost = total_cost(inst, mc_assign)
        for alg in ("FordFulkerson", "EdmondsKarp", "Dinic"):
            other_assign, _, _ = run_algorithm(inst, alg)
            assert mc_cost <= total_cost(inst, other_assign)


def test_ford_fulkerson_step_tracer_matches_final_flow():
    for seed in range(40):
        inst = make_tiny_instance(seed)
        ff_assign, _, ff_aug = run_algorithm(inst, "FordFulkerson")
        trace = ford_fulkerson_trace(inst)
        assert trace["max_flow"] == len(ff_assign)
        assert trace["total_steps"] == ff_aug
        last_step = trace["steps"][-1]
        assert last_step["flow"] == len(ff_assign)
        assert last_step["assign"] == ff_assign
        for idx, step in enumerate(trace["steps"]):
            assert step["step"] == idx
            if idx > 0:
                assert step["flow"] == trace["steps"][idx - 1]["flow"] + step["bottleneck"]
