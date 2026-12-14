"""In-app notifications (Supabase) + optional email delivery via Resend free tier."""
from __future__ import annotations

import logging
import os

import httpx

from core.config import get_supabase_service_role_key, get_supabase_url

logger = logging.getLogger(__name__)


def create_notification(
    *,
    user_id: str,
    kind: str,
    title: str,
    body: str = "",
    link_page: str = "career",
) -> bool:
    """Persist an in-app notification via service_role. Returns True if stored."""
    url, srv = get_supabase_url(), get_supabase_service_role_key()
    if not (url and srv):
        return False
    try:
        res = httpx.post(
            f"{url}/rest/v1/notifications",
            headers={
                "apikey": srv,
                "Authorization": f"Bearer {srv}",
                "Content-Type": "application/json",
            },
            json={
                "user_id": user_id,
                "kind": kind[:40],
                "title": title[:140],
                "body": body[:500],
                "link_page": link_page[:40],
            },
            timeout=6.0,
        )
        return res.status_code in (200, 201, 204)
    except httpx.HTTPError as exc:
        logger.warning("Failed to create notification: %s", exc)
        return False


def send_optional_email(*, to_email: str | None, subject: str, text_body: str) -> tuple[bool, str]:
    """Send transactional email via Resend REST API if configured; otherwise no-op cleanly."""
    api_key = os.environ.get("RESEND_API_KEY", "").strip()
    sender = os.environ.get("EMAIL_FROM", "").strip()
    if not (api_key and sender):
        return False, "Email provider not configured (in-app notification used)."
    if not to_email:
        return False, "Recipient email not provided."
    try:
        res = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={"from": sender, "to": [to_email], "subject": subject[:140], "text": text_body[:4000]},
            timeout=8.0,
        )
        if res.status_code in (200, 201):
            return True, "sent"
        return False, f"Email API HTTP {res.status_code}"
    except httpx.HTTPError:
        return False, "Email API unreachable"
