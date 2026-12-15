"""Phase 7: Realtime messaging metadata, attachments, blocks, abuse reports, interviews (.ics), and notifications."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user, require_roles
from core.career.ics import build_interview_ics, parse_to_utc
from core.career.notifications import create_notification
from core.career.resume_parser import sanitize_filename
from core.rate_limit import enforce_rate_limit
from core.supabase_client import rest_request, storage_signed_url, storage_upload

router = APIRouter(prefix="/api", tags=["comms-and-interviews"])

MAX_ATTACHMENT_BYTES = 5_000_000


def _detect_attachment_type(raw: bytes, filename: str | None) -> tuple[str, str]:
    if raw.startswith(b"%PDF"):
        return "application/pdf", "pdf"
    if raw.startswith(b"PK\x03\x04"):
        return "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png", "png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "image/jpeg", "jpg"
    try:
        raw.decode("utf-8-sig")
        if b"\x00" not in raw[:2048]:
            return "text/plain", "txt"
    except UnicodeDecodeError:
        pass
    raise HTTPException(status_code=400, detail="Unsupported attachment type. Use PDF, DOCX, TXT, PNG, or JPEG.")


class BlockBody(BaseModel):
    blocked_id: uuid.UUID


class ReportBody(BaseModel):
    reported_user_id: uuid.UUID
    message_id: int | None = None
    reason: str = Field(..., min_length=5, max_length=1000)


class SendMessageBody(BaseModel):
    recipient_id: uuid.UUID
    body: str = Field(..., min_length=1, max_length=2000)
    attachment_path: str | None = None
    attachment_name: str | None = None
    attachment_mime: str | None = None
    attachment_size: int | None = None


class MarkReadBody(BaseModel):
    peer_id: uuid.UUID


class InterviewCreateBody(BaseModel):
    student_id: uuid.UUID
    job_id: uuid.UUID | None = None
    title: str = Field(..., min_length=2, max_length=160)
    starts_at: str
    ends_at: str
    timezone: str = Field("UTC", min_length=1, max_length=64)
    meeting_mode: str = Field("webrtc", pattern="^(webrtc|jitsi|external)$")
    meeting_ref: str = Field("", max_length=300)


class InterviewUpdateBody(BaseModel):
    status: str = Field(..., pattern="^(scheduled|rescheduled|cancelled|completed)$")


@router.get("/career/messages/unread")
def get_unread_counts(user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "messages",
        access_token=user.access_token,
        params={"recipient": f"eq.{user.user_id}", "read_at": "is.null", "select": "sender"},
    ) or []
    by_sender: dict[str, int] = {}
    for r in rows:
        sid = str(r["sender"])
        by_sender[sid] = by_sender.get(sid, 0) + 1
    return {"total_unread": len(rows), "by_sender": by_sender}


@router.post("/career/messages/send")
def send_message(payload: SendMessageBody, user: AuthUser = Depends(get_current_user)):
    enforce_rate_limit(f"user:{user.user_id}", "chat_send", limit=60, window_seconds=300)
    if payload.attachment_path and not payload.attachment_path.startswith(f"{user.user_id}/"):
        raise HTTPException(status_code=403, detail="Attachment path must belong to the sender.")

    insert_data: dict[str, object] = {
        "sender": user.user_id,
        "recipient": str(payload.recipient_id),
        "body": payload.body.strip(),
    }
    if payload.attachment_path:
        insert_data["attachment_path"] = payload.attachment_path
        insert_data["attachment_name"] = sanitize_filename(payload.attachment_name, "bin")
        insert_data["attachment_mime"] = (payload.attachment_mime or "application/octet-stream")[:120]
        insert_data["attachment_size"] = min(max(int(payload.attachment_size or 0), 0), MAX_ATTACHMENT_BYTES)

    rows = rest_request(
        "POST",
        "messages",
        access_token=user.access_token,
        json_body=insert_data,
        prefer="return=representation",
    )
    create_notification(
        user_id=str(payload.recipient_id),
        kind="message",
        title=f"New message from {user.full_name or 'AllocIQ user'}",
        body=payload.body.strip()[:120],
        link_page="career",
    )
    return {"message": rows[0] if isinstance(rows, list) and rows else rows}


@router.post("/career/messages/mark-read")
def mark_messages_read(payload: MarkReadBody, user: AuthUser = Depends(get_current_user)):
    now_iso = datetime.now(timezone.utc).isoformat()
    rest_request(
        "PATCH",
        "messages",
        access_token=user.access_token,
        params={
            "recipient": f"eq.{user.user_id}",
            "sender": f"eq.{payload.peer_id}",
            "read_at": "is.null",
        },
        json_body={"read_at": now_iso},
    )
    return {"status": "ok"}


@router.post("/career/messages/attachments")
def upload_chat_attachment(file: UploadFile = File(...), user: AuthUser = Depends(get_current_user)):
    enforce_rate_limit(f"user:{user.user_id}", "chat_attachment", limit=20, window_seconds=3600)
    raw = file.file.read(MAX_ATTACHMENT_BYTES + 1)
    if not raw:
        raise HTTPException(status_code=400, detail="Attachment is empty.")
    if len(raw) > MAX_ATTACHMENT_BYTES:
        raise HTTPException(status_code=413, detail="Attachment must be under 5 MB.")
    mime, ext = _detect_attachment_type(raw, file.filename)
    path = f"{user.user_id}/{uuid.uuid4()}.{ext}"
    storage_upload("chat-attachments", path, raw, mime, access_token=user.access_token)
    return {
        "attachment_path": path,
        "attachment_name": sanitize_filename(file.filename, ext),
        "attachment_mime": mime,
        "attachment_size": len(raw),
    }


@router.get("/career/messages/attachments/sign")
def sign_chat_attachment(path: str, user: AuthUser = Depends(get_current_user)):
    if ".." in path or path.startswith("/"):
        raise HTTPException(status_code=400, detail="Invalid attachment path.")
    signed = storage_signed_url("chat-attachments", path, access_token=user.access_token, expires_in=60)
    return {"url": signed, "expires_in": 60}


@router.get("/career/blocks")
def list_blocks(user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "blocked_users",
        access_token=user.access_token,
        params={"blocker_id": f"eq.{user.user_id}", "select": "blocked_id,created_at"},
    ) or []
    return {"blocks": rows}


@router.post("/career/blocks")
def block_user(payload: BlockBody, user: AuthUser = Depends(get_current_user)):
    if str(payload.blocked_id) == user.user_id:
        raise HTTPException(status_code=400, detail="You cannot block yourself.")
    rest_request(
        "POST",
        "blocked_users",
        access_token=user.access_token,
        params={"on_conflict": "blocker_id,blocked_id"},
        json_body={"blocker_id": user.user_id, "blocked_id": str(payload.blocked_id)},
        prefer="resolution=merge-duplicates",
    )
    return {"status": "blocked"}


@router.delete("/career/blocks/{blocked_id}")
def unblock_user(blocked_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request(
        "DELETE",
        "blocked_users",
        access_token=user.access_token,
        params={"blocker_id": f"eq.{user.user_id}", "blocked_id": f"eq.{blocked_id}"},
    )
    return {"status": "unblocked"}


@router.post("/career/reports")
def report_abuse(payload: ReportBody, user: AuthUser = Depends(get_current_user)):
    enforce_rate_limit(f"user:{user.user_id}", "abuse_report", limit=10, window_seconds=3600)
    if str(payload.reported_user_id) == user.user_id:
        raise HTTPException(status_code=400, detail="Cannot report yourself.")
    rows = rest_request(
        "POST",
        "abuse_reports",
        access_token=user.access_token,
        json_body={
            "reporter_id": user.user_id,
            "reported_user_id": str(payload.reported_user_id),
            "message_id": payload.message_id,
            "reason": payload.reason.strip(),
        },
        prefer="return=representation",
    )
    return {"report": rows[0] if isinstance(rows, list) and rows else rows}


@router.get("/admin/reports")
def admin_list_reports(user: AuthUser = Depends(require_roles("admin"))):
    rows = rest_request(
        "GET",
        "abuse_reports",
        access_token=user.access_token,
        params={"select": "*", "order": "created_at.desc", "limit": "100"},
    ) or []
    return {"reports": rows}


class UpdateReportBody(BaseModel):
    status: str = Field(..., pattern="^(open|reviewed|resolved)$")


@router.patch("/admin/reports/{report_id}")
def admin_update_report(
    report_id: uuid.UUID,
    payload: UpdateReportBody,
    user: AuthUser = Depends(require_roles("admin")),
):
    rows = rest_request(
        "PATCH",
        "abuse_reports",
        access_token=user.access_token,
        params={"id": f"eq.{report_id}"},
        json_body={"status": payload.status},
        prefer="return=representation",
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Report not found.")
    return {"report": rows[0]}


@router.post("/career/interviews")
def schedule_interview(
    payload: InterviewCreateBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    try:
        start_utc = parse_to_utc(payload.starts_at, payload.timezone)
        end_utc = parse_to_utc(payload.ends_at, payload.timezone)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if end_utc <= start_utc:
        raise HTTPException(status_code=400, detail="End time must be after start time.")

    meeting_ref = payload.meeting_ref.strip()
    if payload.meeting_mode == "jitsi" and not meeting_ref:
        meeting_ref = f"https://meet.jit.si/allociq-{uuid.uuid4()}"
    elif payload.meeting_mode == "external" and meeting_ref:
        p = urlparse(meeting_ref)
        if p.scheme.lower() != "https" or not p.hostname:
            raise HTTPException(status_code=400, detail="External meeting URL must use https://.")

    rows = rest_request(
        "POST",
        "interviews",
        access_token=user.access_token,
        json_body={
            "student_id": str(payload.student_id),
            "hr_user_id": user.user_id,
            "job_id": str(payload.job_id) if payload.job_id else None,
            "title": payload.title.strip(),
            "starts_at": start_utc.isoformat(),
            "ends_at": end_utc.isoformat(),
            "timezone": payload.timezone.strip(),
            "meeting_mode": payload.meeting_mode,
            "meeting_ref": meeting_ref,
            "status": "scheduled",
        },
        prefer="return=representation",
    )
    created = rows[0] if isinstance(rows, list) and rows else rows
    create_notification(
        user_id=str(payload.student_id),
        kind="interview",
        title=f"Interview scheduled: {payload.title.strip()}",
        body=f"{start_utc.strftime('%Y-%m-%d %H:%M')} UTC ({payload.timezone})",
        link_page="career",
    )
    return {"interview": created}


@router.get("/career/interviews")
def list_interviews(user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "interviews",
        access_token=user.access_token,
        params={"select": "*", "order": "starts_at.asc", "limit": "50"},
    ) or []
    return {"interviews": rows}


@router.patch("/career/interviews/{interview_id}")
def update_interview_status(
    interview_id: uuid.UUID,
    payload: InterviewUpdateBody,
    user: AuthUser = Depends(get_current_user),
):
    rows = rest_request(
        "PATCH",
        "interviews",
        access_token=user.access_token,
        params={"id": f"eq.{interview_id}"},
        json_body={"status": payload.status},
        prefer="return=representation",
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Interview not found.")
    return {"interview": rows[0]}


@router.get("/career/interviews/{interview_id}/ics")
def download_interview_ics(interview_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "interviews",
        access_token=user.access_token,
        params={"id": f"eq.{interview_id}", "select": "*"},
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Interview not found.")
    iv = rows[0]
    ics_bytes = build_interview_ics(
        uid=str(iv["id"]),
        title=str(iv["title"]),
        starts_at_iso=str(iv["starts_at"]),
        ends_at_iso=str(iv["ends_at"]),
        tz_name=str(iv.get("timezone") or "UTC"),
        description=f"AllocIQ Interview ({iv.get('meeting_mode', 'webrtc')}). Link: {iv.get('meeting_ref', '')}",
        location=str(iv.get("meeting_ref") or "AllocIQ Video Call"),
        status=str(iv.get("status") or "scheduled"),
    )
    return Response(
        content=ics_bytes,
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="allociq-interview-{str(interview_id)[:8]}.ics"'},
    )


@router.get("/career/notifications")
def list_notifications(user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "notifications",
        access_token=user.access_token,
        params={"user_id": f"eq.{user.user_id}", "select": "*", "order": "created_at.desc", "limit": "30"},
    ) or []
    unread = sum(1 for r in rows if not r.get("read_at"))
    return {"notifications": rows, "unread": unread}


@router.post("/career/notifications/{notif_id}/read")
def mark_notification_read(notif_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request(
        "PATCH",
        "notifications",
        access_token=user.access_token,
        params={"id": f"eq.{notif_id}", "user_id": f"eq.{user.user_id}"},
        json_body={"read_at": datetime.now(timezone.utc).isoformat()},
    )
    return {"status": "ok"}


@router.post("/career/notifications/read-all")
def mark_all_notifications_read(user: AuthUser = Depends(get_current_user)):
    rest_request(
        "PATCH",
        "notifications",
        access_token=user.access_token,
        params={"user_id": f"eq.{user.user_id}", "read_at": "is.null"},
        json_body={"read_at": datetime.now(timezone.utc).isoformat()},
    )
    return {"status": "ok"}
