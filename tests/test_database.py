"""Database integrity tests: triggers (INSERT & UPDATE), CHECK constraints, 3NF views, and 10 report queries."""
import sqlite3
from pathlib import Path

import pytest

from db.database import load_report_queries, run_all_algorithms_and_persist
from etl.generator import write_raw_dataset
from etl.pipeline import run_etl


def _build_temp_db(tmp_path: Path) -> sqlite3.Connection:
    raw_dir = tmp_path / "raw"
    db_path = tmp_path / "db_test.db"
    write_raw_dataset(raw_dir=raw_dir, n_students=150, seed=42)
    conn, _ = run_etl(db_path=db_path, raw_dir=raw_dir)
    return conn


def test_capacity_triggers_block_insert_and_update_overfill(tmp_path: Path):
    conn = _build_temp_db(tmp_path)
    try:
        oid_1, cap_1 = conn.execute(
            "SELECT opening_id, capacity FROM opening ORDER BY capacity ASC, opening_id ASC LIMIT 1"
        ).fetchone()
        oid_2, cap_2 = conn.execute(
            "SELECT opening_id, capacity FROM opening WHERE opening_id != ? ORDER BY capacity ASC, opening_id ASC LIMIT 1",
            (oid_1,),
        ).fetchone()
        rid = conn.execute(
            "INSERT INTO algo_run(algorithm, kind, matched) VALUES ('ManualTest', 'PLACEMENT', 0)"
        ).lastrowid
        sids = [r[0] for r in conn.execute("SELECT student_id FROM student ORDER BY student_id LIMIT ?", (cap_1 + 2,))]

        # Fill oid_1 completely to capacity.
        for sid in sids[:cap_1]:
            conn.execute("INSERT INTO allocation(run_id, student_id, opening_id) VALUES (?, ?, ?)", (rid, sid, oid_1))

        # Trigger 1 (BEFORE INSERT) must reject exceeding capacity.
        with pytest.raises(sqlite3.IntegrityError, match="capacity exceeded"):
            conn.execute("INSERT INTO allocation(run_id, student_id, opening_id) VALUES (?, ?, ?)", (rid, sids[cap_1], oid_1))

        # Place extra student into oid_2, then attempt UPDATE move into full oid_1 -> Trigger 2 must reject.
        conn.execute("INSERT INTO allocation(run_id, student_id, opening_id) VALUES (?, ?, ?)", (rid, sids[cap_1], oid_2))
        with pytest.raises(sqlite3.IntegrityError, match="capacity exceeded"):
            conn.execute(
                "UPDATE allocation SET opening_id = ? WHERE run_id = ? AND student_id = ?",
                (oid_1, rid, sids[cap_1]),
            )
    finally:
        conn.close()


def test_all_views_and_ten_report_queries_execute_cleanly(tmp_path: Path):
    conn = _build_temp_db(tmp_path)
    try:
        run_all_algorithms_and_persist(conn)

        for view in (
            "v_candidate_edges",
            "v_allocation_detail",
            "v_final_allocation",
            "v_opening_fill_rate",
            "v_unplaced_students",
            "v_branch_placement",
            "v_algo_comparison",
        ):
            rows = conn.execute(f"SELECT * FROM {view}").fetchall()
            assert isinstance(rows, list)
            assert len(rows) > 0, f"Expected non-empty view {view}"

        queries = load_report_queries()
        assert len(queries) == 10
        for q in queries:
            res = conn.execute(q["sql"]).fetchall()
            assert len(res) > 0, f"Expected non-empty result for {q['id']}: {q['title']}"
    finally:
        conn.close()
