"""Phase 7 tests: RFC 5545 .ics invites, timezone conversion, email fallback, and Permissions-Policy."""
from __future__ import annotations

from fastapi.testclient import TestClient

from api.main import app
from core.career.ics import build_interview_ics
from core.career.notifications import send_optional_email


def test_ics_generator_rfc5545_and_timezone_conversion():
    data = build_interview_ics(
        uid="iv-123",
        title="Backend Interview, Round 1; Team\\A",
        starts_at_iso="2026-12-20T14:30:00",
        ends_at_iso="2026-12-20T15:30:00",
        tz_name="Asia/Kolkata",
        description="Line 1\n" + ("A" * 100),
        location="https://meet.jit.si/allociq-test-room",
    )
    text = data.decode("utf-8")
    assert "\r\n" in text
    assert "BEGIN:VCALENDAR" in text
    assert "BEGIN:VEVENT" in text
    # 14:30 IST (UTC+5:30) == 09:00 UTC
    assert "DTSTART:20261220T090000Z" in text
    assert "DTEND:20261220T100000Z" in text
    assert "Round 1\\;" in text
    assert "Team\\\\A" in text
    # Every unfolded line respects RFC 5545 75-octet folding
    for line in text.split("\r\n"):
        assert len(line.encode("utf-8")) <= 75


def test_email_notification_degrades_gracefully_without_key(monkeypatch):
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    monkeypatch.delenv("EMAIL_FROM", raising=False)
    sent, note = send_optional_email(to_email="a@b.edu", subject="Test", text_body="Hello")
    assert sent is False
    assert "not configured" in note.lower()


def test_permissions_policy_allows_self_camera_and_mic():
    with TestClient(app) as client:
        r = client.get("/api/health")
        assert r.status_code == 200
        policy = r.headers.get("permissions-policy", "")
        assert "camera=(self)" in policy
        assert "microphone=(self)" in policy
        assert "geolocation=()" in policy
