"""Read-only SQL Console endpoint with 10 prepared nested/correlated report queries."""
import re
import time

from fastapi import APIRouter, HTTPException

from api.schemas import SqlExecuteRequest
from db.database import get_connection, load_report_queries

router = APIRouter(prefix="/api/sql", tags=["sql-console"])

_FORBIDDEN_KEYWORDS = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|VACUUM|REINDEX|PRAGMA)\b",
    re.IGNORECASE,
)


def _strip_sql_comments(sql: str) -> str:
    no_block = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    lines = [re.sub(r"--.*$", "", line) for line in no_block.splitlines()]
    return "\n".join(lines).strip()


@router.get("/presets")
def get_sql_presets():
    """Return the 10 prepared nested/correlated SQL report queries plus views and schema catalog."""
    queries = load_report_queries()
    conn = get_connection(read_only=True)
    try:
        objects = [
            dict(r)
            for r in conn.execute(
                "SELECT type, name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name"
            ).fetchall()
        ]
    finally:
        conn.close()
    return {
        "queries": queries,
        "schema_objects": objects,
    }


@router.post("/execute")
def execute_readonly_sql(payload: SqlExecuteRequest):
    """Execute a strictly read-only SELECT / WITH query against the SQLite DB."""
    raw_sql = payload.sql.strip()
    cleaned = _strip_sql_comments(raw_sql).rstrip(";").strip()
    if not cleaned:
        raise HTTPException(status_code=400, detail="SQL query cannot be empty.")

    if ";" in cleaned:
        raise HTTPException(status_code=400, detail="Only a single read-only SELECT statement is allowed.")

    upper_head = cleaned.lstrip("(").upper()
    if not (upper_head.startswith("SELECT") or upper_head.startswith("WITH")):
        raise HTTPException(status_code=400, detail="Read-only SQL Console accepts only SELECT or WITH queries.")

    if _FORBIDDEN_KEYWORDS.search(cleaned):
        raise HTTPException(status_code=400, detail="Mutation or DDL keywords are forbidden in the read-only SQL Console.")

    conn = get_connection(read_only=True)
    try:
        t0 = time.perf_counter()
        cur = conn.execute(cleaned)
        columns = [desc[0] for desc in (cur.description or [])]
        all_rows = cur.fetchmany(501)
        runtime_ms = round((time.perf_counter() - t0) * 1000.0, 3)
        truncated = len(all_rows) > 500
        rows = [list(r) for r in all_rows[:500]]
        return {
            "columns": columns,
            "rows": rows,
            "row_count": len(rows),
            "truncated": truncated,
            "runtime_ms": runtime_ms,
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"SQL execution error: {exc}") from exc
    finally:
        conn.close()
