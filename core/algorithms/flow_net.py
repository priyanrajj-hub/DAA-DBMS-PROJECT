"""Residual flow network representation (edge i and i^1 form a forward/reverse pair).

Flow construction:
    Source --(cap=1)--> Student --(cap=1, cost=w)--> Opening --(cap=opening.capacity)--> Sink
By the integrality theorem, every integral s-t flow maps 1-to-1 to a valid matching
respecting per-student single-seat limits and per-opening capacities.
"""
from dataclasses import dataclass

INF = float("inf")
W_STUDENT = 10
W_COMPANY_DIV = 4


@dataclass(frozen=True, slots=True)
class Edge:
    """Eligible and preferred (student, opening) candidate edge in the bipartite graph."""

    sid: int
    oid: int
    rank: int
    score: int
    cgpa: float


class Instance:
    """Bipartite matching problem instance for a single category (PLACEMENT / INTERNSHIP / PROJECT)."""

    def __init__(self, kind: str, capacity: dict[int, int], edges: list[Edge]) -> None:
        self.kind = kind
        self.capacity = dict(capacity)
        self.edges = list(edges)
        self.students = sorted({e.sid for e in self.edges})
        self.by_student: dict[int, list[Edge]] = {}
        for e in self.edges:
            self.by_student.setdefault(e.sid, []).append(e)
        for lst in self.by_student.values():
            lst.sort(key=lambda e: e.rank)
        self.rank: dict[tuple[int, int], int] = {(e.sid, e.oid): e.rank for e in self.edges}
        # Opening's preference ordering over students: higher score, then higher CGPA, then lower sid.
        self.key: dict[tuple[int, int], tuple[int, float, int]] = {
            (e.sid, e.oid): (-e.score, -e.cgpa, e.sid) for e in self.edges
        }


def edge_cost(e: Edge) -> int:
    """Edge cost for Min-Cost Max-Flow: 10*rank + (100 - score)//4.

    Student preference rank dominates; company score breaks ties cleanly.
    """
    return W_STUDENT * e.rank + (100 - e.score) // W_COMPANY_DIV


class FlowNet:
    """Adjacency-list residual flow network using paired edge indices (e and e ^ 1)."""

    def __init__(self, n: int) -> None:
        self.n = n
        self.g: list[list[int]] = [[] for _ in range(n)]
        self.to: list[int] = []
        self.cap: list[int | float] = []
        self.cost: list[int] = []
        self.augmentations = 0

    def add_edge(self, u: int, v: int, c: int, w: int = 0) -> int:
        """Add directed edge u -> v with capacity c, cost w, and its residual partner v -> u."""
        fwd = len(self.to)
        self.g[u].append(fwd)
        self.to.append(v)
        self.cap.append(c)
        self.cost.append(w)

        rev = len(self.to)
        self.g[v].append(rev)
        self.to.append(u)
        self.cap.append(0)
        self.cost.append(-w)
        return fwd


def build_network(
    inst: Instance,
    with_cost: bool = False,
) -> tuple[FlowNet, int, int, list[tuple[int, int, int]], dict[int, tuple[str, int]]]:
    """Build S -> student -> opening -> T flow network and return (net, S, T, edge_meta, node_info)."""
    sidx = {sid: 2 + i for i, sid in enumerate(inst.students)}
    oids = sorted(inst.capacity)
    oidx = {oid: 2 + len(sidx) + i for i, oid in enumerate(oids)}

    net = FlowNet(2 + len(sidx) + len(oids))
    S, T = 0, 1
    node_info: dict[int, tuple[str, int]] = {S: ("source", 0), T: ("sink", 0)}

    for sid, idx in sidx.items():
        node_info[idx] = ("student", sid)
        net.add_edge(S, idx, 1)

    meta: list[tuple[int, int, int]] = []
    for e in inst.edges:
        eid = net.add_edge(sidx[e.sid], oidx[e.oid], 1, edge_cost(e) if with_cost else 0)
        meta.append((eid, e.sid, e.oid))

    for oid, idx in oidx.items():
        node_info[idx] = ("opening", oid)
        net.add_edge(idx, T, inst.capacity[oid])

    return net, S, T, meta, node_info


def extract(net: FlowNet, meta: list[tuple[int, int, int]]) -> dict[int, int]:
    """Decode matching from saturated middle edges (residual forward capacity == 0)."""
    return {sid: oid for eid, sid, oid in meta if net.cap[eid] == 0}
