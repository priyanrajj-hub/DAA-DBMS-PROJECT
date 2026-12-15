"""SQLite connection management, read-only SQL authorizer, query loader, and first-run seeding."""
import sqlite3
import time
from pathlib import Path
from typing import Any

from core.config import BUNDLED_RAW_DIR, DB_PATH, KINDS, RAW_DIR, SQL_DIR

_ALLOWED_READ_ACTIONS = {
    sqlite3.SQLITE_SELECT,
    sqlite3.SQLITE_READ,
    sqlite3.SQLITE_FUNCTION,
}


def _readonly_authorizer(action: int, arg1: str | None, arg2: str | None, db_name: str | None, source: str | None) -> int:
    """Strictly allow read-only SELECT queries at the SQLite authorizer layer."""
    if action in _ALLOWED_READ_ACTIONS:
        return sqlite3.SQLITE_OK
    if action == sqlite3.SQLITE_PRAGMA and (arg1 or "").lower() in {"table_info", "index_list", "table_list"}:
        return sqlite3.SQLITE_OK
    return sqlite3.SQLITE_DENY


def get_connection(db_path: Path | str | None = None, read_only: bool = False) -> sqlite3.Connection:
    """Open a SQLite connection (with strict authorizer and timeout guard when read_only=True)."""
    resolved = Path(DB_PATH if db_path is None else db_path).resolve()
    if read_only:
        conn = sqlite3.connect(f"file:{resolved.as_posix()}?mode=ro", uri=True, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.set_authorizer(_readonly_authorizer)
        deadline = time.monotonic() + 2.5

        def _timeout_guard() -> int:
            return 1 if time.monotonic() > deadline else 0

        conn.set_progress_handler(_timeout_guard, 10000)
        return conn

    conn = sqlite3.connect(str(resolved), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def load_report_queries(sql_dir: Path = SQL_DIR) -> list[dict[str, str]]:
    """Parse -- Q<n>: blocks from sql/queries.sql into structured metadata + SQL."""
    text = (sql_dir / "queries.sql").read_text(encoding="utf-8")
    blocks = text.split("\n-- Q")[1:]
    queries: list[dict[str, str]] = []
    for block in blocks:
        header, sql = block.split("\n", 1)
        q_num, title = header.split(":", 1)
        queries.append({
            "id": f"Q{q_num.strip()}",
            "title": title.strip(),
            "sql": sql.strip(),
        })
    return queries


def load_instance_from_db(conn: sqlite3.Connection, kind: str):
    """Build a bipartite Instance object from v_candidate_edges and opening table."""
    from core.algorithms.flow_net import Edge, Instance

    cap = {
        int(row["opening_id"]): int(row["capacity"])
        for row in conn.execute("SELECT opening_id, capacity FROM opening WHERE kind = ?", (kind,))
    }
    rows = conn.execute(
        "SELECT student_id, opening_id, pref_rank, score, cgpa FROM v_candidate_edges WHERE kind = ?",
        (kind,),
    )
    edges = [
        Edge(
            sid=int(r["student_id"]),
            oid=int(r["opening_id"]),
            rank=int(r["pref_rank"]),
            score=int(r["score"]),
            cgpa=float(r["cgpa"]),
        )
        for r in rows
    ]
    return Instance(kind=kind, capacity=cap, edges=edges)


def run_all_algorithms_and_persist(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Execute all 6 algorithms across all 3 categories and store runs + allocations in DB."""
    from core.algorithms.evaluator import ALGORITHMS, evaluate, run_algorithm

    results: list[dict[str, Any]] = []
    for kind in KINDS:
        inst = load_instance_from_db(conn, kind)
        for alg in ALGORITHMS:
            assign, runtime_ms, aug = run_algorithm(inst, alg)
            metrics = evaluate(inst, assign)
            cur = conn.execute(
                """
                INSERT INTO algo_run(algorithm, kind, matched, avg_rank, top_choice, blocking_pairs, runtime_ms, augmentations)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    alg,
                    kind,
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
            results.append({
                "run_id": run_id,
                "algorithm": alg,
                "kind": kind,
                **metrics,
                "runtime_ms": round(runtime_ms, 4),
                "augmentations": aug,
            })
    conn.commit()
    return results


def ensure_operational_schema(conn: sqlite3.Connection) -> None:
    """Idempotently migrate pre-existing SQLite DB files to include institution_config, offer_status, and audit_log."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS institution_config (
            institution_id      INTEGER PRIMARY KEY CHECK (institution_id = 1),
            college_name        TEXT    NOT NULL DEFAULT 'Campus Career & Placement Cell',
            college_short       TEXT    NOT NULL DEFAULT 'AllocIQ Campus',
            coordinator_name    TEXT    NOT NULL DEFAULT 'Training & Placement Officer',
            coordinator_email   TEXT    NOT NULL DEFAULT 'placement@college.edu',
            academic_cycle      TEXT    NOT NULL DEFAULT '2026–27 Placement Cycle',
            gpa_scale           REAL    NOT NULL DEFAULT 10.0 CHECK (gpa_scale IN (4.0, 10.0, 100.0)),
            one_offer_policy    TEXT    NOT NULL DEFAULT 'PER_CATEGORY' CHECK (one_offer_policy IN ('PER_CATEGORY', 'SINGLE_BEST_OFFER')),
            admin_lock_enabled  INTEGER NOT NULL DEFAULT 0 CHECK (admin_lock_enabled IN (0, 1)),
            admin_pin_hash      TEXT,
            admin_hmac_secret   TEXT,
            updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
        )
        """
    )
    conn.execute("INSERT OR IGNORE INTO institution_config(institution_id) VALUES (1)")
    inst_cols = {r["name"] for r in conn.execute("PRAGMA table_info(institution_config)").fetchall()}
    if "admin_lock_enabled" not in inst_cols:
        conn.execute("ALTER TABLE institution_config ADD COLUMN admin_lock_enabled INTEGER NOT NULL DEFAULT 0")
    if "admin_pin_hash" not in inst_cols:
        conn.execute("ALTER TABLE institution_config ADD COLUMN admin_pin_hash TEXT")
    if "admin_hmac_secret" not in inst_cols:
        conn.execute("ALTER TABLE institution_config ADD COLUMN admin_hmac_secret TEXT")

    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS audit_log (
            audit_id    INTEGER PRIMARY KEY AUTOINCREMENT,
            actor       TEXT    NOT NULL DEFAULT 'coordinator',
            action      TEXT    NOT NULL,
            entity_type TEXT    NOT NULL,
            entity_id   TEXT,
            detail_json TEXT    NOT NULL DEFAULT '{}',
            created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC, audit_id DESC)")

    cols = {r["name"] for r in conn.execute("PRAGMA table_info(allocation)").fetchall()}
    if "offer_status" not in cols:
        conn.execute(
            "ALTER TABLE allocation ADD COLUMN offer_status TEXT NOT NULL DEFAULT 'PENDING' "
            "CHECK (offer_status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'HOLD'))"
        )
        conn.execute("ALTER TABLE allocation ADD COLUMN offer_updated_at TEXT")
        # Rebuild allocation views cleanly so offer_status is exposed
        for v in (
            "v_algo_comparison",
            "v_branch_placement",
            "v_unplaced_students",
            "v_opening_fill_rate",
            "v_final_allocation",
            "v_allocation_detail",
            "v_latest_algo_run",
            "v_candidate_edges",
            "v_edge_raw",
        ):
            conn.execute(f"DROP VIEW IF EXISTS {v}")
        conn.executescript((SQL_DIR / "views.sql").read_text(encoding="utf-8"))
    conn.commit()


def ensure_seeded(db_path: Path | str | None = None, raw_dir: Path | None = None) -> None:
    """Seed raw data, ETL database, and initial algorithm runs if missing or empty."""
    from etl.generator import write_raw_dataset
    from etl.pipeline import run_etl

    db_path = Path(DB_PATH if db_path is None else db_path)
    raw_dir = Path(RAW_DIR if raw_dir is None else raw_dir)
    if not (raw_dir / "students_raw.csv").exists() or not (raw_dir / "openings_raw.json").exists():
        if (BUNDLED_RAW_DIR / "students_raw.csv").exists() and (BUNDLED_RAW_DIR / "openings_raw.json").exists():
            raw_dir.mkdir(parents=True, exist_ok=True)
            (raw_dir / "students_raw.csv").write_text(
                (BUNDLED_RAW_DIR / "students_raw.csv").read_text(encoding="utf-8"),
                encoding="utf-8",
            )
            (raw_dir / "openings_raw.json").write_text(
                (BUNDLED_RAW_DIR / "openings_raw.json").read_text(encoding="utf-8"),
                encoding="utf-8",
            )
        else:
            write_raw_dataset(raw_dir=raw_dir)

    needs_etl = not db_path.exists()
    if not needs_etl:
        try:
            conn = get_connection(db_path)
            s_count = conn.execute("SELECT COUNT(*) FROM student").fetchone()[0]
            r_count = conn.execute("SELECT COUNT(*) FROM algo_run").fetchone()[0]
            conn.close()
            if s_count == 0:
                needs_etl = True
            elif r_count == 0:
                conn = get_connection(db_path)
                run_all_algorithms_and_persist(conn)
                conn.close()
        except sqlite3.Error:
            needs_etl = True

    if needs_etl:
        conn, _ = run_etl(db_path=db_path, raw_dir=raw_dir)
        try:
            run_all_algorithms_and_persist(conn)
            from core.ai.vector_store import ensure_rag_populated

            ensure_rag_populated(conn, prefer_neural=False)
        finally:
            conn.close()
    else:
        conn = get_connection(db_path)
        try:
            ensure_operational_schema(conn)
            from core.ai.vector_store import ensure_rag_populated

            ensure_rag_populated(conn, prefer_neural=False)
        finally:
            conn.close()
