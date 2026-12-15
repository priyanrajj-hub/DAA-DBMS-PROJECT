"""Data Studio endpoints: upload raw CSV/JSON, side-by-side preview, quality logs, Clean & Load."""
import csv
import io
import json

from fastapi import APIRouter, File, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse

from api.schemas import OnlineDatasetRequest
from core.auth import authorize_core_endpoint
from core.config import DB_PATH, RAW_DIR
from core.rate_limit import client_ip_key, enforce_rate_limit
from core.security import (
    MAX_CSV_UPLOAD_BYTES,
    MAX_JSON_UPLOAD_BYTES,
    record_audit,
)
from db.database import ensure_operational_schema, get_connection, run_all_algorithms_and_persist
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
        raw_bytes = await students_file.read(MAX_CSV_UPLOAD_BYTES + 1)
        if len(raw_bytes) > MAX_CSV_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"students CSV exceeds maximum upload limit ({MAX_CSV_UPLOAD_BYTES // (1024 * 1024)} MB).",
            )
        try:
            students_csv_text = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            students_csv_text = raw_bytes.decode("latin-1")

    if openings_file is not None:
        raw_bytes = await openings_file.read(MAX_JSON_UPLOAD_BYTES + 1)
        if len(raw_bytes) > MAX_JSON_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"openings JSON exceeds maximum upload limit ({MAX_JSON_UPLOAD_BYTES // (1024 * 1024)} MB).",
            )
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
    request: Request,
    students_file: UploadFile | None = File(default=None),
    openings_file: UploadFile | None = File(default=None),
):
    """Preview messy uploaded CSV/JSON rows next to cleaned output without writing to DB."""
    conn_check = get_connection()
    try:
        ensure_operational_schema(conn_check)
        actor = authorize_core_endpoint(
            request,
            conn_check,
            allowed_roles=("admin",),
            enforce_pin_in_local_demo=False,
        )
    finally:
        conn_check.close()
    enforce_rate_limit(actor if actor != "local_demo" else client_ip_key(request), "data_preview", limit=30, window_seconds=3600)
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
    request: Request,
    students_file: UploadFile | None = File(default=None),
    openings_file: UploadFile | None = File(default=None),
):
    """Run ETL cleaning pipeline, load 3NF SQLite tables, and execute all 6 algorithms x 3 categories."""
    conn_check = get_connection()
    try:
        ensure_operational_schema(conn_check)
        actor = authorize_core_endpoint(request, conn_check, allowed_roles=("admin",))
    finally:
        conn_check.close()
    enforce_rate_limit(actor if actor != "coordinator" else client_ip_key(request), "data_studio_write", limit=20, window_seconds=3600)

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
            record_audit(conn, "ETL_CLEAN_AND_LOAD", "dataset", None, summary["stats"], actor=actor)
            conn.commit()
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
def reset_to_synthetic(request: Request):
    """Regenerate seeded synthetic messy raw files, run ETL, and recompute all algorithm runs."""
    conn_check = get_connection()
    try:
        ensure_operational_schema(conn_check)
        actor = authorize_core_endpoint(request, conn_check, allowed_roles=("admin",))
    finally:
        conn_check.close()
    enforce_rate_limit(actor if actor != "coordinator" else client_ip_key(request), "data_studio_write", limit=20, window_seconds=3600)

    write_raw_dataset(raw_dir=RAW_DIR, n_students=150, seed=42)
    conn, summary = run_etl(db_path=DB_PATH, raw_dir=RAW_DIR)
    try:
        runs = run_all_algorithms_and_persist(conn)
        record_audit(conn, "ETL_RESET_SYNTHETIC", "dataset", "seed=42", summary["stats"], actor=actor)
        conn.commit()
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
def load_online_dataset(payload: OnlineDatasetRequest, request: Request):
    """Fetch a real online CSV/JSON dataset from GitHub or a custom URL, clean via ETL, and load into DB."""
    conn_check = get_connection()
    try:
        ensure_operational_schema(conn_check)
        actor = authorize_core_endpoint(
            request,
            conn_check,
            allowed_roles=("admin",),
            enforce_pin_in_local_demo=not payload.preview_only,
        )
        if payload.preview_only:
            actor = actor if actor != "local_demo" else client_ip_key(request)
    finally:
        conn_check.close()
    enforce_rate_limit(actor, "data_online_fetch", limit=15, window_seconds=3600)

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
            record_audit(conn, "ETL_LOAD_ONLINE", "dataset", label, summary["stats"], actor=actor)
            conn.commit()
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


@router.get("/template/students.csv")
def download_students_template():
    """Download a ready-to-fill college student roster CSV template supporting any department."""
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow([
        "Roll No", "Student Name", "Branch", "CGPA", "Backlogs",
        "Resume", "Pref_Placement", "Pref_Internship", "Pref_Project",
    ])
    writer.writerows([
        [
            "23CS001", "Aarav Sharma", "CSE", "8.65", "0",
            "Built REST APIs in python, sql, react, and aws", "Google > Microsoft > Zoho", "Google STEP > Microsoft Explore", "Prof Rao > Prof Iyer",
        ],
        [
            "23AIML014", "Priya Nair", "AI & ML", "82.4%", "none",
            "Worked on scikit-learn models, pandas data analysis, and postgresql", "NVIDIA > Amazon > Deloitte", "NVIDIA Research > Flipkart", "Prof Menon > Prof Singh",
        ],
        [
            "23EC022", "Karthik Verma", "ECE", "7,92", "1",
            "Embedded C++, verilog, arduino, iot sensors", "Qualcomm > Texas Instruments > Bosch", "Qualcomm Hardware > Intel Labs", "Prof Kulkarni",
        ],
    ])
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="allociq_students_template.csv"'},
    )


@router.get("/template/openings.json")
def download_openings_template():
    """Download a ready-to-edit openings JSON template for new college drives."""
    template = [
        {
            "org_name": "Google",
            "kind": "PLACEMENT",
            "title": "Software Engineer (University Grad)",
            "capacity": 4,
            "min_cgpa": 7.5,
            "max_backlogs": 0,
            "branches": ["CSE", "IT", "AIML", "ECE"],
            "skills": ["python", "java", "c++", "dsa"],
        },
        {
            "org_name": "Deloitte",
            "kind": "PLACEMENT",
            "title": "Analyst — Tech Consulting",
            "capacity": 6,
            "min_cgpa": 6.8,
            "max_backlogs": 1,
            "branches": ["all"],
            "skills": ["sql", "python", "data analysis"],
        },
        {
            "org_name": "Prof Rao",
            "kind": "PROJECT",
            "title": "Distributed Systems & Cloud Capstone",
            "capacity": 4,
            "min_cgpa": 7.0,
            "max_backlogs": 1,
            "branches": ["all"],
            "skills": ["python", "cloud", "sql"],
        },
    ]
    return StreamingResponse(
        iter([json.dumps(template, indent=2)]),
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="allociq_openings_template.json"'},
    )
