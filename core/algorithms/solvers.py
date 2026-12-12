"""Pure Python implementations of all 6 allocation algorithms plus Ford-Fulkerson step tracer."""
import sys
from collections import deque
from typing import Any

from core.algorithms.flow_net import FlowNet, INF, Instance, build_network, extract

sys.setrecursionlimit(25000)


def _push(net: FlowNet, parent: list[int], s: int, t: int) -> int:
    """Push bottleneck flow along the parent chain from s to t and update residual edges."""
    bottleneck = INF
    v = t
    while v != s:
        e = parent[v]
        if net.cap[e] < bottleneck:
            bottleneck = net.cap[e]
        v = net.to[e ^ 1]

    b_int = int(bottleneck)
    v = t
    while v != s:
        e = parent[v]
        net.cap[e] -= b_int
        net.cap[e ^ 1] += b_int
        v = net.to[e ^ 1]
    net.augmentations += 1
    return b_int


def ford_fulkerson(net: FlowNet, s: int, t: int) -> int:
    """Ford-Fulkerson with iterative DFS augmenting paths.

    Time complexity: O(E * F), where F <= |students| is the maximum flow value.
    Space complexity: O(V + E).
    """
    flow = 0
    while True:
        parent = [-1] * net.n
        seen = [False] * net.n
        stack = [s]
        seen[s] = True
        while stack and not seen[t]:
            u = stack.pop()
            for e in net.g[u]:
                v = net.to[e]
                if net.cap[e] > 0 and not seen[v]:
                    seen[v] = True
                    parent[v] = e
                    stack.append(v)
        if not seen[t]:
            return flow
        flow += _push(net, parent, s, t)


def ford_fulkerson_trace(inst: Instance) -> dict[str, Any]:
    """Run Ford-Fulkerson DFS while recording every augmenting path, residual edges, and re-routings.

    Used by Matching Lab's interactive 'Step Through Augmenting Paths' visualization.
    """
    net, s, t, meta, node_info = build_network(inst, with_cost=False)
    steps: list[dict[str, Any]] = []
    prev_assign: dict[int, int] = {}
    flow = 0

    def snapshot_loads(assign: dict[int, int]) -> dict[int, int]:
        loads = {oid: 0 for oid in inst.capacity}
        for oid in assign.values():
            loads[oid] = loads.get(oid, 0) + 1
        return loads

    steps.append({
        "step": 0,
        "flow": 0,
        "bottleneck": 0,
        "path_nodes": [],
        "path_edges": [],
        "rerouted_students": [],
        "newly_placed_students": [],
        "assign": {},
        "opening_loads": snapshot_loads({}),
        "description": f"Initial residual network: {len(inst.students)} students, {len(inst.capacity)} openings, 0 flow.",
    })

    while True:
        parent = [-1] * net.n
        seen = [False] * net.n
        stack = [s]
        seen[s] = True
        while stack and not seen[t]:
            u = stack.pop()
            for e in net.g[u]:
                v = net.to[e]
                if net.cap[e] > 0 and not seen[v]:
                    seen[v] = True
                    parent[v] = e
                    stack.append(v)
        if not seen[t]:
            break

        # Reconstruct edge sequence from S -> T before mutating capacities.
        edge_chain: list[int] = []
        v = t
        while v != s:
            e = parent[v]
            edge_chain.append(e)
            v = net.to[e ^ 1]
        edge_chain.reverse()

        bottleneck = min(int(net.cap[e]) for e in edge_chain)
        path_edges: list[dict[str, Any]] = []
        path_nodes: list[dict[str, Any]] = [{"kind": node_info[s][0], "id": node_info[s][1]}]

        for e in edge_chain:
            u = net.to[e ^ 1]
            w = net.to[e]
            u_kind, u_id = node_info[u]
            w_kind, w_id = node_info[w]
            is_backward = (e % 2) == 1
            cap_before = int(net.cap[e])
            rev_before = int(net.cap[e ^ 1])

            net.cap[e] -= bottleneck
            net.cap[e ^ 1] += bottleneck

            path_nodes.append({"kind": w_kind, "id": w_id})
            path_edges.append({
                "from_kind": u_kind,
                "from_id": u_id,
                "to_kind": w_kind,
                "to_id": w_id,
                "is_backward": is_backward,
                "residual_before": cap_before,
                "residual_after": int(net.cap[e]),
                "reverse_residual_before": rev_before,
                "reverse_residual_after": int(net.cap[e ^ 1]),
            })

        net.augmentations += 1
        flow += bottleneck
        curr_assign = extract(net, meta)

        newly_placed = [sid for sid in curr_assign if sid not in prev_assign]
        rerouted = [
            {"student_id": sid, "from_opening_id": prev_assign[sid], "to_opening_id": curr_assign[sid]}
            for sid in curr_assign
            if sid in prev_assign and prev_assign[sid] != curr_assign[sid]
        ]

        if rerouted:
            desc = (
                f"Step {net.augmentations}: Augmenting path used {sum(1 for pe in path_edges if pe['is_backward'])} "
                f"backward residual edge(s), re-routing {len(rerouted)} student(s) to seat student #{newly_placed[0]} "
                f"(Total flow: {flow})."
            )
        elif newly_placed:
            sid_new = newly_placed[0]
            oid_new = curr_assign[sid_new]
            desc = (
                f"Step {net.augmentations}: Direct augmenting path seated student #{sid_new} -> "
                f"opening #{oid_new} (Total flow: {flow})."
            )
        else:
            desc = f"Step {net.augmentations}: Pushed +{bottleneck} flow (Total flow: {flow})."

        steps.append({
            "step": net.augmentations,
            "flow": flow,
            "bottleneck": bottleneck,
            "path_nodes": path_nodes,
            "path_edges": path_edges,
            "rerouted_students": rerouted,
            "newly_placed_students": newly_placed,
            "assign": curr_assign,
            "opening_loads": snapshot_loads(curr_assign),
            "description": desc,
        })
        prev_assign = curr_assign

    return {
        "max_flow": flow,
        "total_steps": len(steps) - 1,
        "reroute_steps": sum(1 for st in steps if st["rerouted_students"]),
        "steps": steps,
    }


def edmonds_karp(net: FlowNet, s: int, t: int) -> int:
    """Edmonds-Karp: Ford-Fulkerson using BFS shortest augmenting paths.

    Time complexity: O(V * E^2) worst case, independent of capacities.
    Space complexity: O(V + E).
    """
    flow = 0
    while True:
        parent = [-1] * net.n
        seen = [False] * net.n
        q = deque([s])
        seen[s] = True
        while q and not seen[t]:
            u = q.popleft()
            for e in net.g[u]:
                v = net.to[e]
                if net.cap[e] > 0 and not seen[v]:
                    seen[v] = True
                    parent[v] = e
                    q.append(v)
        if not seen[t]:
            return flow
        flow += _push(net, parent, s, t)


def dinic(net: FlowNet, s: int, t: int) -> int:
    """Dinic's algorithm: BFS level graph + DFS blocking flow with current-arc pointer.

    Time complexity: O(E * sqrt(V)) on unit-capacity bipartite networks; O(V^2 * E) general.
    Space complexity: O(V + E).
    """
    flow = 0
    while True:
        level = [-1] * net.n
        level[s] = 0
        q = deque([s])
        while q:
            u = q.popleft()
            for e in net.g[u]:
                v = net.to[e]
                if net.cap[e] > 0 and level[v] < 0:
                    level[v] = level[u] + 1
                    q.append(v)
        if level[t] < 0:
            return flow

        it = [0] * net.n

        def dfs(u: int, pushed: int | float) -> int | float:
            if u == t:
                return pushed
            adj = net.g[u]
            while it[u] < len(adj):
                e = adj[it[u]]
                v = net.to[e]
                if net.cap[e] > 0 and level[v] == level[u] + 1:
                    tr = dfs(v, min(pushed, net.cap[e]))
                    if tr > 0:
                        net.cap[e] -= tr
                        net.cap[e ^ 1] += tr
                        return tr
                it[u] += 1
            return 0

        while True:
            pushed = dfs(s, INF)
            if pushed == 0:
                break
            net.augmentations += 1
            flow += int(pushed)


def min_cost_max_flow(net: FlowNet, s: int, t: int) -> tuple[int, int]:
    """Successive shortest augmenting paths via SPFA (with Small-Label-First optimization).

    Maximizes total seats filled first, then minimizes total preference & quality cost.
    Time complexity: O(F * V * E) worst case, typically much faster with SLF on sparse bipartite graphs.
    Space complexity: O(V + E).
    """
    flow = 0
    total_cost = 0
    while True:
        dist = [INF] * net.n
        inq = [False] * net.n
        parent = [-1] * net.n
        dist[s] = 0
        q: deque[int] = deque([s])
        inq[s] = True
        while q:
            u = q.popleft()
            inq[u] = False
            du = dist[u]
            for e in net.g[u]:
                if net.cap[e] > 0:
                    v = net.to[e]
                    nd = du + net.cost[e]
                    if nd < dist[v]:
                        dist[v] = nd
                        parent[v] = e
                        if not inq[v]:
                            inq[v] = True
                            if q and nd < dist[q[0]]:
                                q.appendleft(v)
                            else:
                                q.append(v)
        if dist[t] == INF:
            return flow, total_cost
        b = _push(net, parent, s, t)
        flow += b
        total_cost += b * int(dist[t])


def greedy(inst: Instance) -> dict[int, int]:
    """Greedy baseline: sort students by CGPA descending; each picks highest-ranked free opening.

    Time complexity: O(S log S + E), where S = |students|. Not guaranteed optimal.
    Space complexity: O(S + O).
    """
    remaining = dict(inst.capacity)
    assign: dict[int, int] = {}
    ordered_students = sorted(inst.students, key=lambda sid: (-inst.by_student[sid][0].cgpa, sid))
    for sid in ordered_students:
        for edge in inst.by_student[sid]:
            if remaining.get(edge.oid, 0) > 0:
                remaining[edge.oid] -= 1
                assign[sid] = edge.oid
                break
    return assign


def gale_shapley(inst: Instance) -> dict[int, int]:
    """Student-proposing Deferred Acceptance with capacities (Hospital-Residents problem).

    Produces a student-optimal stable matching with 0 blocking pairs.
    Time complexity: O(E log C_max) with heap/sort per proposal, bounded by O(E) proposals.
    Space complexity: O(S + O).
    """
    next_idx = {sid: 0 for sid in inst.students}
    held: dict[int, list[tuple[tuple[int, float, int], int]]] = {oid: [] for oid in inst.capacity}
    free = deque(inst.students)

    while free:
        sid = free.popleft()
        prefs = inst.by_student[sid]
        while next_idx[sid] < len(prefs):
            edge = prefs[next_idx[sid]]
            next_idx[sid] += 1
            oid = edge.oid
            bucket = held[oid]
            bucket.append((inst.key[(sid, oid)], sid))
            if len(bucket) <= inst.capacity[oid]:
                break
            bucket.sort()
            worst_key, worst_sid = bucket.pop()
            if worst_sid == sid:
                continue
            free.append(worst_sid)
            break

    return {sid: oid for oid, bucket in held.items() for _, sid in bucket}
