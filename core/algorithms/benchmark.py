"""Scalability benchmark across 100 to 3,200 students on synthetic bipartite instances."""
import csv
import json
import random
from pathlib import Path
from typing import Any

from core.algorithms.evaluator import ALGORITHMS, run_algorithm
from core.algorithms.flow_net import Edge, Instance
from core.config import RESULTS_DIR


def random_instance(n: int, seed: int = 1, deg: int = 6, cap: int = 6) -> Instance:
    """Generate a reproducible sparse bipartite instance with n students and max(4, n//8) openings."""
    rng = random.Random(seed)
    m = max(4, n // 8)
    edges: list[Edge] = []
    for s in range(n):
        for rank, o in enumerate(rng.sample(range(m), min(deg, m)), 1):
            edges.append(Edge(s, o, rank, rng.randint(30, 100), round(rng.uniform(5.0, 10.0), 2)))
    return Instance("BENCH", {o: cap for o in range(m)}, edges)


def run_benchmark(
    sizes: tuple[int, ...] = (100, 200, 400, 800, 1600, 3200),
    repeats: int = 2,
    save_results: bool = True,
    results_dir: Path = RESULTS_DIR,
) -> list[dict[str, Any]]:
    """Run all 6 algorithms across scaling student sizes and persist CSV + JSON results."""
    table: list[dict[str, Any]] = []
    for n in sizes:
        inst = random_instance(n)
        row: dict[str, Any] = {"students": n, "openings": len(inst.capacity), "edges": len(inst.edges)}
        for alg in ALGORITHMS:
            best_ms = min(run_algorithm(inst, alg)[1] for _ in range(repeats))
            row[alg] = round(best_ms, 3)
        table.append(row)

    if save_results:
        results_dir.mkdir(parents=True, exist_ok=True)
        csv_path = results_dir / "benchmark.csv"
        fieldnames = ["students", "openings", "edges", *ALGORITHMS]
        with csv_path.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=fieldnames)
            writer.writeheader()
            writer.writerows(table)
        json_path = results_dir / "benchmark.json"
        json_path.write_text(json.dumps(table, indent=2), encoding="utf-8")

    return table


if __name__ == "__main__":
    rows = run_benchmark()
    for r in rows:
        print(r)
