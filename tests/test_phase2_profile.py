"""Phase 2 tests: DOCX/PDF/TXT parsing, zip-bomb guards, profile CRUD, resume versioning, delete-my-data."""
from __future__ import annotations

import io
import zipfile
from typing import Any

import httpx
import pytest
from docx import Document
from fastapi.testclient import TestClient

from api.main import app
from core.career.resume_parser import parse_resume_bytes, redact_pii, sanitize_filename
from tests.test_phase1_auth_security import STUDENT_ID, TEST_SUPABASE_URL, _make_es256_pair, _sign_token


def _make_docx_bytes(text: str) -> bytes:
    doc = Document()
    doc.add_heading("Student Resume", level=1)
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_resume_parser_docx_txt_and_safety_guards():
    long_text = (
        "Aarav Sharma | aarav@college.edu | +91 9876543210 | https://github.com/aarav\n"
        "Education: B.Tech CSE 2027\nSkills: Python, FastAPI, PostgreSQL, Docker, React\n"
        "Projects: Built an allocation engine improving seat placement by 18%."
    )
    docx_bytes = _make_docx_bytes(long_text)
    parsed = parse_resume_bytes(docx_bytes, "../../evil/my resume?.docx")
    assert parsed.ext == "docx"
    assert "FastAPI" in parsed.text
    assert "/" not in parsed.safe_filename
    assert ".." not in parsed.safe_filename

    redacted = redact_pii(parsed.text)
    assert "aarav@college.edu" not in redacted
    assert "9876543210" not in redacted
    assert "https://github.com/aarav" not in redacted

    # Fake zip without word/document.xml rejected
    bad_zip = io.BytesIO()
    with zipfile.ZipFile(bad_zip, "w") as zf:
        zf.writestr("hello.txt", "not a docx")
    with pytest.raises(ValueError, match="Word"):
        parse_resume_bytes(bad_zip.getvalue(), "fake.docx")

    # Compression bomb simulation (high ratio)
    bomb_buf = io.BytesIO()
    with zipfile.ZipFile(bomb_buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("word/document.xml", "A" * 500_000)
    with pytest.raises(ValueError, match="compression ratio|safety limit"):
        parse_resume_bytes(bomb_buf.getvalue(), "bomb.docx")

    assert sanitize_filename("../bad\\name:1.pdf", "pdf").endswith(".pdf")

    # Binary null bytes rejected
    with pytest.raises(ValueError):
        parse_resume_bytes(b"\x00\x01\x02" * 60, "bin.txt")

    # Too short rejected
    with pytest.raises(ValueError, match="minimum 100"):
        parse_resume_bytes(b"tiny resume", "short.txt")


def test_profile_crud_resume_versioning_and_delete_my_data(monkeypatch):
    es_priv, es_jwk = _make_es256_pair()
    monkeypatch.setenv("AUTH_MODE", "supabase")
    monkeypatch.setenv("SUPABASE_URL", TEST_SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "srv-key")

    calls: list[tuple[str, str]] = []
    resumes_store: list[dict[str, Any]] = []

    class Resp:
        def __init__(self, code: int, data: Any = None):
            self.status_code = code
            self._data = data
            self.content = b"ok" if data is not None else b""

        def json(self):
            return self._data

        def raise_for_status(self):
            pass

    def fake_get(url: str, *args, **kwargs):
        if url.endswith("/.well-known/jwks.json"):
            return Resp(200, {"keys": [es_jwk]})
        if url.endswith("/rest/v1/profiles"):
            return Resp(200, [{
                "id": STUDENT_ID, "role": "student", "hr_status": "none",
                "full_name": "Stu", "company_name": "", "headline": "",
                "portfolio_url": "", "github_url": "", "email_visible": False,
                "ai_consent": False, "ai_consent_at": None,
            }])
        raise AssertionError(f"Unexpected get {url}")

    def fake_request(method: str, url: str, *args, **kwargs):
        calls.append((method, url))
        if "/rest/v1/rpc/consume_rate_limit" in url:
            return Resp(200, [{"allowed": True, "remaining": 9, "reset_at": "2099-01-01T00:00:00+00:00"}])
        if url.endswith("/rest/v1/resumes"):
            if method == "GET":
                return Resp(200, list(resumes_store))
            if method == "POST":
                row = {"id": f"00000000-0000-4000-8000-00000000000{len(resumes_store)+1}", **kwargs["json"]}
                resumes_store.append(row)
                return Resp(201, [row])
            if method in ("PATCH", "DELETE"):
                return Resp(200, [])
        if "/storage/v1/object/resumes/" in url and method == "POST":
            return Resp(200, {"Key": "ok"})
        if "/rest/v1/student_" in url or "/rest/v1/profiles" in url or "/rest/v1/data_deletion_log" in url:
            return Resp(200, [kwargs.get("json") or {}])
        if "/storage/v1/object/list/" in url:
            return Resp(200, [{"name": "v1.pdf"}])
        if "/storage/v1/object/" in url and method == "DELETE":
            return Resp(200, [])
        raise AssertionError(f"Unexpected request {method} {url}")

    monkeypatch.setattr(httpx, "get", fake_get)
    monkeypatch.setattr(httpx, "request", fake_request)
    monkeypatch.setattr(httpx, "post", lambda url, *a, **kw: fake_request("POST", url, *a, **kw))
    monkeypatch.setattr(httpx, "delete", lambda url, *a, **kw: Resp(200, {}))

    tok = _sign_token(es_priv, "ES256", "es-kid-1", STUDENT_ID)
    hdr = {"Authorization": f"Bearer {tok}"}

    with TestClient(app) as client:
        # Reject non-HTTPS portfolio URL
        bad = client.put("/api/career/profile", headers=hdr, json={"portfolio_url": "http://insecure.example"})
        assert bad.status_code == 400

        # Upload resume v1 then v2 -> version increments cleanly
        sample = _make_docx_bytes("Built scalable backend systems using Python, SQL, FastAPI, Docker, and React. Reduced latency by 30% across 100+ tests.")
        r1 = client.post("/api/career/resumes", headers=hdr, files={"resume": ("cv.docx", sample, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")})
        assert r1.status_code == 200
        assert r1.json()["resume"]["version"] == 1
        assert "extracted_text_redacted" not in r1.json()["resume"]

        r2 = client.post("/api/career/resumes", headers=hdr, files={"resume": ("cv2.docx", sample, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")})
        assert r2.status_code == 200
        assert r2.json()["resume"]["version"] == 2

        # Delete my data requires exact confirmation phrase
        assert client.request("DELETE", "/api/career/profile/me", headers=hdr, json={"confirm": "no"}).status_code == 400
        ok_del = client.request("DELETE", "/api/career/profile/me", headers=hdr, json={"confirm": "DELETE MY DATA"})
        assert ok_del.status_code == 200
        assert any("/rest/v1/data_deletion_log" in u for _, u in calls)
        assert any("/storage/v1/object/resumes" in u and m == "DELETE" for m, u in calls)
