"""Phase 8 end-to-end flow test spanning Phases 1 through 7 with strict cross-user isolation."""
from __future__ import annotations

import base64
import io
import uuid
from typing import Any

import httpx
from docx import Document
from fastapi.testclient import TestClient

from api.main import app
from core.career import market_data, portfolio_reviewer
from tests.test_phase1_auth_security import ADMIN_ID, HR_ID, STUDENT_ID, TEST_SUPABASE_URL, _make_es256_pair, _sign_token

STUDENT_B_ID = "22222222-2222-4222-8222-222222222222"


def _make_docx(text: str) -> bytes:
    doc = Document()
    doc.add_paragraph(text)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_full_career_platform_end_to_end_flow(monkeypatch):
    es_priv, es_jwk = _make_es256_pair()
    monkeypatch.setenv("AUTH_MODE", "supabase")
    monkeypatch.setenv("SUPABASE_URL", TEST_SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "srv")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("RESEND_API_KEY", raising=False)
    market_data._local_cache.clear()

    # In-memory RLS-simulating store
    store: dict[str, list[dict[str, Any]]] = {
        "profiles": [
            {"id": STUDENT_ID, "role": "student", "hr_status": "none", "full_name": "Aarav", "company_name": "", "headline": "", "portfolio_url": "", "github_url": "", "email_visible": False, "ai_consent": False, "ai_consent_at": None},
            {"id": STUDENT_B_ID, "role": "student", "hr_status": "none", "full_name": "Meera", "company_name": "", "headline": "", "portfolio_url": "", "github_url": "", "email_visible": False, "ai_consent": False, "ai_consent_at": None},
            {"id": HR_ID, "role": "hr", "hr_status": "verified", "full_name": "Priya HR", "company_name": "Acme", "headline": "", "portfolio_url": "", "github_url": "", "email_visible": False, "ai_consent": False, "ai_consent_at": None},
            {"id": ADMIN_ID, "role": "admin", "hr_status": "none", "full_name": "Admin", "company_name": "", "headline": "", "portfolio_url": "", "github_url": "", "email_visible": False, "ai_consent": False, "ai_consent_at": None},
        ],
        "student_profiles": [],
        "student_skills": [],
        "student_projects": [],
        "student_certificates": [],
        "resumes": [],
        "ats_analyses": [],
        "skill_roadmaps": [],
        "roadmap_tasks": [],
        "portfolio_reviews": [],
        "job_postings": [],
        "applications": [],
        "application_events": [],
        "hr_private_notes": [],
        "messages": [],
        "blocked_users": [],
        "interviews": [],
        "notifications": [],
    }

    def _caller_uid(headers: dict[str, str]) -> str | None:
        auth = headers.get("Authorization", "")
        if not auth.startswith("Bearer "):
            return None
        tok = auth[7:]
        if tok == "srv":
            return "SERVICE"
        import jwt
        return jwt.decode(tok, options={"verify_signature": False}).get("sub")

    def _filter_rows(table: str, params: dict[str, Any], uid: str | None) -> list[dict[str, Any]]:
        rows = list(store.get(table, []))
        # Enforce minimal RLS semantics for cross-student isolation
        if table in {"resumes", "ats_analyses", "skill_roadmaps", "roadmap_tasks", "student_skills"} and uid not in (None, "SERVICE"):
            rows = [r for r in rows if r.get("user_id") == uid]
        if table == "hr_private_notes" and uid not in (HR_ID, ADMIN_ID, "SERVICE"):
            return []
        if table == "applications" and uid not in (HR_ID, ADMIN_ID, "SERVICE"):
            rows = [r for r in rows if r.get("student_id") == uid]
        for k, v in (params or {}).items():
            if k in {"select", "order", "limit", "on_conflict"}:
                continue
            sv = str(v)
            if sv.startswith("eq."):
                val = sv[3:]
                if val == "true":
                    rows = [r for r in rows if r.get(k) is True]
                elif val == "false":
                    rows = [r for r in rows if r.get(k) is False]
                else:
                    rows = [r for r in rows if str(r.get(k)) == val]
            elif sv.startswith("gte."):
                rows = [r for r in rows if float(r.get(k) or 0) >= float(sv[4:])]
            elif sv.startswith("is.null"):
                rows = [r for r in rows if r.get(k) is None]
            elif sv.startswith("in.("):
                ids = set(sv[4:-1].split(","))
                rows = [r for r in rows if str(r.get(k)) in ids]
        return rows

    class Resp:
        def __init__(self, code: int, data: Any = None):
            self.status_code = code
            self._data = data
            self.content = b"ok" if data is not None else b""
        def json(self): return self._data
        def raise_for_status(self): pass

    def fake_get(url: str, *a, **kw):
        if "jwks.json" in url:
            return Resp(200, {"keys": [es_jwk]})
        if "remotive.com" in url:
            return Resp(200, {"jobs": [{"title": "Backend Engineer", "company_name": "Acme", "url": "https://remotive.com/jobs/1", "description": "python sql docker fastapi"}]})
        if "jobicy.com" in url:
            return Resp(200, {"jobs": []})
        if "arbeitnow.com" in url:
            return Resp(200, {"data": []})
        if "ec.europa.eu/esco" in url:
            return Resp(200, {"_embedded": {"results": [{"title": "develop software"}]}})
        if url == "https://api.github.com/repos/octo/allociq":
            return Resp(200, {"description": "AllocIQ", "default_branch": "main", "license": {"key": "mit"}, "stargazers_count": 5, "forks_count": 1, "pushed_at": "2026-12-10T00:00:00Z"})
        if url.endswith("/languages"):
            return Resp(200, {"Python": 5000})
        if url.endswith("/readme"):
            return Resp(200, {"content": base64.b64encode(("Install with pip install -r requirements.txt " * 6).encode()).decode()})
        if url.endswith("/contents"):
            return Resp(200, [{"name": "tests"}])
        if url.endswith("/contents/.github/workflows"):
            return Resp(200, [{"name": "ci.yml"}])
        if url.endswith("/commits"):
            return Resp(200, [{"sha": "a"}, {"sha": "b"}, {"sha": "c"}])
        if "/rest/v1/" in url:
            table = url.split("/rest/v1/", 1)[1]
            uid = _caller_uid(kw.get("headers") or {})
            return Resp(200, _filter_rows(table, kw.get("params") or {}, uid))
        raise AssertionError(f"Unexpected get {url}")

    def fake_request(method: str, url: str, *a, **kw):
        if "/rest/v1/rpc/consume_rate_limit" in url:
            return Resp(200, [{"allowed": True, "remaining": 9, "reset_at": "2099-01-01T00:00:00+00:00"}])
        if "/storage/v1/object/" in url:
            return Resp(200, {"Key": "ok"})
        if "/rest/v1/external_api_cache" in url:
            return Resp(200, [])
        if "/rest/v1/" in url:
            table = url.split("/rest/v1/", 1)[1]
            uid = _caller_uid(kw.get("headers") or {})
            params = kw.get("params") or {}
            if method == "GET":
                return Resp(200, _filter_rows(table, params, uid))
            if method == "POST":
                body = kw.get("json")
                items = body if isinstance(body, list) else [body]
                created = []
                for it in items:
                    row = dict(it)
                    row.setdefault("id", str(uuid.uuid4()))
                    row.setdefault("created_at", "2026-12-14T10:00:00+00:00")
                    row.setdefault("opted_in_at", "2026-12-14T10:00:00+00:00")
                    store.setdefault(table, []).append(row)
                    created.append(row)
                return Resp(201, created)
            if method == "PATCH":
                matched = _filter_rows(table, params, uid)
                for row in matched:
                    row.update(kw.get("json") or {})
                return Resp(200, matched)
            if method == "DELETE":
                matched = set(id(r) for r in _filter_rows(table, params, uid))
                store[table] = [r for r in store.get(table, []) if id(r) not in matched]
                return Resp(200, [])
        raise AssertionError(f"Unexpected request {method} {url}")

    monkeypatch.setattr(httpx, "get", fake_get)
    monkeypatch.setattr(httpx, "request", fake_request)
    monkeypatch.setattr(httpx, "post", lambda u, *a, **kw: fake_request("POST", u, *a, **kw))
    monkeypatch.setattr(portfolio_reviewer, "validate_portfolio_url", lambda u: u)

    stu_hdr = {"Authorization": f"Bearer {_sign_token(es_priv, 'ES256', 'es-kid-1', STUDENT_ID)}"}
    stu_b_hdr = {"Authorization": f"Bearer {_sign_token(es_priv, 'ES256', 'es-kid-1', STUDENT_B_ID)}"}
    hr_hdr = {"Authorization": f"Bearer {_sign_token(es_priv, 'ES256', 'es-kid-1', HR_ID)}"}

    docx = _make_docx(
        "Aarav Student | aarav@college.edu | +91 9876543210 | https://github.com/aarav\n"
        "Education\nB.Tech CSE 2027\nSkills\nPython, SQL, FastAPI, Git, React\n"
        "Projects\n- Built matching engine improving throughput by 20% across 200 tests\n"
        "- Worked on REST dashboards for placement reporting\n"
    )

    with TestClient(app) as client:
        # 1. Student adds skill + uploads private resume
        assert client.post("/api/career/profile/skills", headers=stu_hdr, json={"skill_name": "python", "proficiency": "advanced"}).status_code == 200
        up = client.post("/api/career/resumes", headers=stu_hdr, files={"resume": ("cv.docx", docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")})
        assert up.status_code == 200
        resume_id = up.json()["resume"]["id"]

        # 2. Student B CANNOT see Student A's resume
        b_prof = client.get("/api/career/profile", headers=stu_b_hdr).json()
        assert b_prof["resumes"] == []

        # 3. ATS 4-part analysis with JD saved to history
        ats = client.post(
            "/api/career/analyze",
            headers=stu_hdr,
            data={"role": "backend developer", "job_description": "Need Python, FastAPI, Docker, SQL"},
            files={"resume": ("cv.docx", docx, "application/vnd.openxmlformats-officedocument.wordprocessingml.document")},
        )
        assert ats.status_code == 200
        assert ats.json()["saved_to_history"] is True
        assert "docker" in ats.json()["jd_match"]["missing_skills"]

        # 4. Skill gap & weekly roadmap creation + mark task done
        rm = client.post("/api/career/roadmap", headers=stu_hdr, json={"target_role": "backend developer", "weeks": 4})
        assert rm.status_code == 200
        task_id = rm.json()["tasks"][0]["id"]
        assert client.patch(f"/api/career/roadmap/tasks/{task_id}", headers=stu_hdr, json={"status": "done"}).status_code == 200

        # 5. GitHub repository review
        gh = client.post("/api/career/review/github", headers=stu_hdr, json={"url": "https://github.com/octo/allociq"})
        assert gh.status_code == 200
        assert gh.json()["score"] == 100

        # 6. Verified HR posts a job -> Student opts in & applies -> HR ranks, shortlists & adds private note
        job = client.post(
            "/api/hr/jobs",
            headers=hr_hdr,
            json={"company_name": "Acme", "title": "Backend Intern", "description": "Build FastAPI services with Python, SQL, and Docker.", "required_skills": ["python", "sql", "docker"]},
        )
        assert job.status_code == 200
        job_id = job.json()["job"]["id"]

        app_res = client.post(f"/api/career/jobs/{job_id}/apply", headers=stu_hdr, json={"resume_id": resume_id, "cover_note": "Excited to contribute!"})
        assert app_res.status_code == 200
        app_id = app_res.json()["application"]["id"]

        apps_hr = client.get(f"/api/hr/jobs/{job_id}/applicants", headers=hr_hdr).json()
        assert len(apps_hr["applicants"]) == 1
        assert apps_hr["applicants"][0]["match_reasons_json"]

        assert client.patch(f"/api/hr/applications/{app_id}/status", headers=hr_hdr, json={"status": "shortlisted"}).status_code == 200
        assert client.post(f"/api/hr/applications/{app_id}/notes", headers=hr_hdr, json={"note": "Great FastAPI project"}).status_code == 200

        # 7. Messaging + unread count + interview schedule + .ics download
        msg = client.post("/api/career/messages/send", headers=hr_hdr, json={"recipient_id": STUDENT_ID, "body": "Hi! Can we schedule a call?"})
        assert msg.status_code == 200
        unread = client.get("/api/career/messages/unread", headers=stu_hdr).json()
        assert unread["total_unread"] == 1

        iv = client.post(
            "/api/career/interviews",
            headers=hr_hdr,
            json={
                "student_id": STUDENT_ID,
                "job_id": job_id,
                "title": "Technical Screen",
                "starts_at": "2026-12-22T15:00:00",
                "ends_at": "2026-12-22T16:00:00",
                "timezone": "Asia/Kolkata",
                "meeting_mode": "jitsi",
            },
        )
        assert iv.status_code == 200
        iv_id = iv.json()["interview"]["id"]
        ics = client.get(f"/api/career/interviews/{iv_id}/ics", headers=stu_hdr)
        assert ics.status_code == 200
        assert "DTSTART:20261222T093000Z" in ics.text
