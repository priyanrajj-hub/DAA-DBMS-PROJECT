"""Data Studio endpoints: upload raw CSV/JSON, side-by-side preview, quality logs, Clean & Load."""
import json

from fastapi import APIRouter, File, HTTPException, UploadFile

from api.schemas import OnlineDatasetRequest
from core.config import DB_PATH, RAW_DIR
from db.database import get_connection, run_all_algorithms_and_persist
from etl.generator import write_raw_dataset
from etl.online_adapter import ONLINE_PRESETS, fetch_online_inputs
from etl.pipeline import preview_etl, run_etl

router = APIRouter(prefix="/api/data-studio", tags=["data-studio"])


@router.get("/overview")
def get_data_studio_overview():
    """Return current raw-vs-cleaned preview alongside persisted data_quality_log counts and entries."""
    preview = preview_etl(raw_dir=RAW_DIR)
    conn = get_connection()
    try:
        db_issue_counts = {
            r["issue"]: r["cnt"]
            for r in conn.execute(
                "SELECT issue, COUNT(*) AS cnt FROM data_quality_log GROUP BY issue ORDER BY cnt DESC, issue"
            ).fetchall()
        }
        log_rows = [
            dict(r)
            for r in conn.execute(
                "SELECT log_id, source, issue, detail, raw_value, cleaned_value FROM data_quality_log ORDER BY log_id LIMIT 250"
            ).fetchall()
        ]
        total_logs = conn.execute("SELECT COUNT(*) FROM data_quality_log").fetchone()[0]
    finally:
        conn.close()

    return {
        "preview": preview,
        "db_quality_summary": db_issue_counts,
        "db_quality_total": total_logs,
        "db_quality_logs": log_rows,
    }


async def _read_optional_uploads(
    students_file: UploadFile | None,
    openings_file: UploadFile | None,
) -> tuple[str | None, list | str | None]:
    students_csv_text: str | None = None
    openings_json_data: list | str | None = None

    if students_file is not None:
        raw_bytes = await students_file.read()
        try:
            students_csv_text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            students_csv_text = raw_bytes.decode("latin-1")

    if openings_file is not None:
        raw_bytes = await openings_file.read()
        try:
            parsed = json.loads(raw_bytes.decode("utf-8-sig"))
            if not isinstance(parsed, list):
                raise HTTPException(status_code=400, detail="openings JSON must be a top-level array of opening objects.")
            openings_json_data = parsed
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise HTTPException(status_code=400, detail=f"Invalid openings JSON file: {exc}") from exc

    return students_csv_text, openings_json_data


@router.post("/preview")
async def preview_uploaded_data(
    students_file: UploadFile | None = File(default=None),
    openings_file: UploadFile | None = File(default=None),
):
    """Preview messy uploaded CSV/JSON rows next to cleaned output without writing to DB."""
    students_csv_text, openings_json_data = await _read_optional_uploads(students_file, openings_file)
    try:
        return preview_etl(
            raw_dir=RAW_DIR,
            students_csv_text=students_csv_text,
            openings_json_data=openings_json_data,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to parse uploaded files: {exc}") from exc


@router.post("/clean-and-load")
async def clean_and_load(
    students_file: UploadFile | None = File(default=None),
    openings_file: UploadFile | None = File(default=None),
):
    """Run ETL cleaning pipeline, load 3NF SQLite tables, and execute all 6 algorithms x 3 categories."""
    students_csv_text, openings_json_data = await _read_optional_uploads(students_file, openings_file)
    try:
        conn, summary = run_etl(
            db_path=DB_PATH,
            raw_dir=RAW_DIR,
            students_csv_text=students_csv_text,
            openings_json_data=openings_json_data,
            persist_uploaded_raw=(students_csv_text is not None or openings_json_data is not None),
        )
        try:
            runs = run_all_algorithms_and_persist(conn)
        finally:
            conn.close()
        return {
            "status": "ok",
            "etl_summary": summary,
            "algo_runs_created": len(runs),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Clean & Load failed: {exc}") from exc


@router.post("/reset-synthetic")
def reset_to_synthetic():
    """Regenerate seeded synthetic messy raw files, run ETL, and recompute all algorithm runs."""
    write_raw_dataset(raw_dir=RAW_DIR, n_students=150, seed=42)
    conn, summary = run_etl(db_path=DB_PATH, raw_dir=RAW_DIR)
    try:
        runs = run_all_algorithms_and_persist(conn)
    finally:
        conn.close()
    return {
        "status": "ok",
        "etl_summary": summary,
        "algo_runs_created": len(runs),
    }


@router.get("/online-presets")
def get_online_presets():
    """List curated online placement dataset presets."""
    return {"presets": ONLINE_PRESETS}


@router.post("/load-online")
def load_online_dataset(payload: OnlineDatasetRequest):
    """Fetch a real online CSV/JSON dataset from GitHub or a custom URL, clean via ETL, and load into DB."""
    try:
        students_csv, openings_json, label = fetch_online_inputs(
            preset_id=payload.preset_id,
            students_url=payload.students_url,
            openings_url=payload.openings_url,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to fetch online dataset: {exc}") from exc

    if payload.preview_only:
        preview = preview_etl(
            raw_dir=RAW_DIR,
            students_csv_text=students_csv,
            openings_json_data=openings_json,
        )
        return {"status": "preview", "source_label": label, "preview": preview}

    try:
        conn, summary = run_etl(
            db_path=DB_PATH,
            raw_dir=RAW_DIR,
            students_csv_text=students_csv,
            openings_json_data=openings_json,
            persist_uploaded_raw=True,
        )
        try:
            runs = run_all_algorithms_and_persist(conn)
        finally:
            conn.close()
        return {
            "status": "ok",
            "source_label": label,
            "etl_summary": summary,
            "algo_runs_created": len(runs),
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Online dataset ETL load failed: {exc}") from exc
