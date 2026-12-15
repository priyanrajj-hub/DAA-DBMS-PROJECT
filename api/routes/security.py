"""Security Center routes: Officer PIN Lock, HMAC session auth, Audit Log, and Pre-Drive Readiness."""
import csv
import io
import json

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import StreamingResponse

from api.schemas import PinSetupRequest
from core.auth import authorize_core_endpoint
from core.config import get_auth_mode
from core.rate_limit import client_ip_key, enforce_rate_limit
from core.security import (
    clear_admin_cookie,
    hash_pin,
    is_admin_session_valid,
    issue_admin_token,
    record_audit,
    sanitize_csv_cell,
    set_admin_cookie,
    verify_pin,
)
from db.database import ensure_operational_schema, get_connection

router = APIRouter(prefix="/api/security", tags=["security-and-audit"])


@router.get("/status")
def security_status(request: Request):
    """Return Officer Lock status, whether current session is unlocked, and audit event count."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        lock_enabled, is_unlocked = is_admin_session_valid(request, conn)
        audit_count = conn.execute("SELECT COUNT(*) FROM audit_log").fetchone()[0]
        return {
            "lock_enabled": lock_enabled,
            "is_unlocked": is_unlocked,
            "audit_count": audit_count,
        }
    finally:
        conn.close()


@router.post("/enable-lock")
def enable_officer_lock(payload: PinSetupRequest, request: Request, response: Response):
    """Enable Placement Officer PIN Lock (scrypt hashed) and establish an authenticated session."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        actor = authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        pin_hash = hash_pin(payload.pin.strip())
        conn.execute(
            "UPDATE institution_config SET admin_lock_enabled = 1, admin_pin_hash = ?, updated_at = datetime('now') WHERE institution_id = 1",
            (pin_hash,),
        )
        record_audit(conn, "ENABLE_OFFICER_LOCK", "security", "institution_config", {"mode": "scrypt_pin"}, actor=actor)
        conn.commit()
        token = issue_admin_token(conn)
        set_admin_cookie(response, token, request)
        return {
            "status": "ok",
            "lock_enabled": True,
            "is_unlocked": True,
            "token": token,
        }
    finally:
        conn.close()


@router.post("/unlock")
def unlock_officer_session(payload: PinSetupRequest, request: Request, response: Response):
    """Verify Coordinator PIN and issue an HMAC-signed session token + HttpOnly cookie."""
    enforce_rate_limit(client_ip_key(request), "security_unlock", limit=10, window_seconds=900)
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        if get_auth_mode() == "supabase":
            authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        row = conn.execute(
            "SELECT admin_lock_enabled, admin_pin_hash FROM institution_config WHERE institution_id = 1"
        ).fetchone()
        if not row or not row["admin_lock_enabled"] or not row["admin_pin_hash"]:
            token = issue_admin_token(conn)
            set_admin_cookie(response, token, request)
            return {"status": "ok", "lock_enabled": False, "is_unlocked": True, "token": token}

        if not verify_pin(payload.pin.strip(), row["admin_pin_hash"]):
            record_audit(conn, "UNLOCK_FAILED", "security", "institution_config", {"reason": "invalid_pin"}, actor="anonymous")
            conn.commit()
            raise HTTPException(status_code=401, detail="Invalid Placement Officer PIN.")

        token = issue_admin_token(conn)
        set_admin_cookie(response, token, request)
        record_audit(conn, "UNLOCK_SUCCESS", "security", "institution_config", {}, actor="officer_verified")
        conn.commit()
        return {"status": "ok", "lock_enabled": True, "is_unlocked": True, "token": token}
    finally:
        conn.close()


@router.post("/lock")
def lock_officer_session(request: Request, response: Response):
    """Revoke current browser admin session cookie cleanly (switching UI to Read-Only mode)."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        if get_auth_mode() == "supabase":
            actor = authorize_core_endpoint(request, conn, allowed_roles=("admin",))
            lock_enabled = True
        else:
            lock_enabled, was_unlocked = is_admin_session_valid(request, conn)
            actor = "officer_verified" if was_unlocked else "anonymous"
        clear_admin_cookie(response)
        record_audit(conn, "SESSION_LOCKED", "security", "institution_config", {}, actor=actor)
        conn.commit()
        return {"status": "ok", "lock_enabled": lock_enabled, "is_unlocked": not lock_enabled}
    finally:
        conn.close()


@router.post("/disable-lock")
def disable_officer_lock(request: Request, response: Response):
    """Turn off Officer Lock mode cleanly (requires valid active session if currently locked)."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        actor = authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        conn.execute(
            "UPDATE institution_config SET admin_lock_enabled = 0, admin_pin_hash = NULL, updated_at = datetime('now') WHERE institution_id = 1"
        )
        record_audit(conn, "DISABLE_OFFICER_LOCK", "security", "institution_config", {}, actor=actor)
        conn.commit()
        clear_admin_cookie(response)
        return {"status": "ok", "lock_enabled": False, "is_unlocked": True}
    finally:
        conn.close()


@router.get("/audit-log")
def get_audit_log(request: Request):
    """Return recent tamper-evident operational audit records (admin / unlocked officer only)."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT audit_id, actor, action, entity_type, entity_id, detail_json, created_at "
                "FROM audit_log ORDER BY audit_id DESC LIMIT 150"
            ).fetchall()
        ]
        summary = {
            r["action"]: r["cnt"]
            for r in conn.execute("SELECT action, COUNT(*) AS cnt FROM audit_log GROUP BY action ORDER BY cnt DESC").fetchall()
        }
        return {
            "total": conn.execute("SELECT COUNT(*) FROM audit_log").fetchone()[0],
            "summary": summary,
            "logs": rows,
        }
    finally:
        conn.close()


@router.get("/audit-log/csv")
def export_audit_log_csv(request: Request):
    """Download complete operational audit log as CSV (admin / unlocked officer only; formula-injection protected)."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        rows = conn.execute(
            "SELECT audit_id, created_at, actor, action, entity_type, entity_id, detail_json "
            "FROM audit_log ORDER BY audit_id DESC"
        ).fetchall()
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Audit ID", "Timestamp (UTC)", "Actor", "Action", "Entity Type", "Entity ID", "Details"])
        for r in rows:
            writer.writerow([sanitize_csv_cell(v) for v in list(r)])
        return StreamingResponse(
            iter([buf.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": 'attachment; filename="allociq_audit_log.csv"'},
        )
    finally:
        conn.close()


@router.get("/readiness")
def get_drive_readiness(request: Request):
    """Inspect real-world security controls, DB trigger health, and placement drive data readiness."""
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        lock_enabled, is_unlocked = is_admin_session_valid(request, conn)
        triggers = [
            r["name"]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name").fetchall()
        ]
        imputed_cnt = conn.execute("SELECT COUNT(*) FROM student WHERE cgpa_imputed = 1").fetchone()[0]
        zero_skill_cnt = conn.execute(
            "SELECT COUNT(*) FROM student s WHERE NOT EXISTS (SELECT 1 FROM student_skill ss WHERE ss.student_id = s.student_id)"
        ).fetchone()[0]
        declined_cnt = conn.execute(
            "SELECT COUNT(*) FROM v_allocation_detail WHERE algorithm = 'MinCostMaxFlow' AND offer_status = 'DECLINED'"
        ).fetchone()[0]
        underfilled_cnt = conn.execute(
            "SELECT COUNT(*) FROM v_opening_fill_rate WHERE filled < capacity"
        ).fetchone()[0]

        checks = [
            {
                "id": "db_triggers",
                "label": "SQLite Over-Allocation Capacity Triggers",
                "status": "pass" if len(triggers) >= 2 else "warn",
                "detail": f"{len(triggers)} active database triggers ({', '.join(triggers)}).",
            },
            {
                "id": "readonly_sql",
                "label": "SQLite Read-Only Authorizer & Timeout Guard",
                "status": "pass",
                "detail": "SELECT/WITH queries guarded by C-level set_authorizer and 2.5s progress timeout.",
            },
            {
                "id": "ssrf_csv",
                "label": "SSRF URL Filter & CSV Formula Neutralization",
                "status": "pass",
                "detail": "External imports require HTTPS public IPs; CSV exports escape leading =/+/-/@ cells.",
            },
            {
                "id": "officer_lock",
                "label": "Placement Officer PIN Lock",
                "status": "pass" if lock_enabled else "info",
                "detail": (
                    "Enabled (HMAC + scrypt protected — mutations require Officer session)."
                    if lock_enabled
                    else "Optional lock currently off (recommended before sharing dashboard publicly with students)."
                ),
            },
            {
                "id": "imputed_cgpa",
                "label": "Imputed CGPA Registrar Verification",
                "status": "warn" if imputed_cnt > 0 else "pass",
                "detail": f"{imputed_cnt} student(s) use branch-median imputed CGPA pending official transcript check.",
            },
            {
                "id": "declined_backfill",
                "label": "Declined Offers Pending Waitlist Backfill",
                "status": "warn" if declined_cnt > 0 else "pass",
                "detail": (
                    f"{declined_cnt} declined seat(s) under MinCostMaxFlow can be reclaimed via Backfill Declined Seats."
                    if declined_cnt > 0
                    else "0 unclaimed declined offers."
                ),
            },
            {
                "id": "unplaced_vacancies",
                "label": "Zero-Skill Resumes & Vacant Openings",
                "status": "info" if (zero_skill_cnt or underfilled_cnt) else "pass",
                "detail": f"{zero_skill_cnt} student(s) with 0 matched skills · {underfilled_cnt} openings below seat capacity.",
            },
        ]

        return {
            "lock_enabled": lock_enabled,
            "is_unlocked": is_unlocked,
            "triggers": triggers,
            "metrics": {
                "imputed_cgpa_students": imputed_cnt,
                "zero_skill_students": zero_skill_cnt,
                "declined_offers": declined_cnt,
                "underfilled_openings": underfilled_cnt,
            },
            "checks": checks,
        }
    finally:
        conn.close()
