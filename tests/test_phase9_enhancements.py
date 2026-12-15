"""Phase 9 tests: public Remotive preview, saved resume ATS, bulk skills, HR opted-in snapshot, CSV safety, reports PATCH, review DELETE, and vercel.json headers."""
from __future__ import annotations

import json
import uuid
from pathlib import Path

from fastapi.testclient import TestClient

from api.main import app
from api.routes import career, comms, hr, portfolio, profile
from core import auth as auth_mod
from core.auth import AuthUser, get_current_user
from core.career import market_data
from core.rate_limit import clear_local_rate_limits

STUDENT_ID = "11111111-1111-4111-8111-111111111111"
HR_ID = "33333333-3333-4333-8333-333333333333"
ADMIN_ID = "55555555-5555-4555-8555-555555555555"


def _user(uid: str, role: str, hr_status: str = "none") -> AuthUser:
    return AuthUser(
        user_id=uid,
        email=f"{role}@test.local",
        role=role,
        hr_status=hr_status,
        full_name=f"Test {role.title()}",
        company_name="Acme" if role == "hr" else "",
        headline="",
        portfolio_url="",
        github_url="",
        email_visible=False,
        ai_consent=False,
        ai_consent_at=None,
        access_token="tok-test",
    )


def test_public_remote_jobs_preview_returns_attributed_https_jobs(monkeypatch):
    clear_local_rate_limits()
    market_data._local_cache.clear()
    sample = [
        {"title": f"Engineer {i}", "company_name": f"Co {i}", "url": f"https://remotive.com/job/{i}"}
        for i in range(8)
    ] + [{"title": "Bad", "company_name": "Evil", "url": "javascript:alert(1)"}]
    monkeypatch.setattr(career, "fetch_live_market_jobs", lambda *_a, **_kw: (sample, {"remotive": 8}, 8))
    monkeypatch.setattr(career, "fetch_remotive_jobs", lambda role: sample)

    client = TestClient(app)
    res = client.get("/api/public/remote-jobs?role=python")
    assert res.status_code == 200
    data = res.json()
    assert len(data["jobs"]) == 6
    assert all(j["url"].startswith("https://") for j in data["jobs"])
    assert "Remotive" in data["attribution"]["name"]
    assert "Jobicy" in data["attribution"]["name"]


def test_analyze_saved_resume_and_bulk_skills(monkeypatch):
    clear_local_rate_limits()
    rid = str(uuid.uuid4())
    captured: dict = {}

    def fake_rest(method, table, *, access_token=None, params=None, json_body=None, prefer=None, use_service_role=False):
        if method == "GET" and table == "resumes":
            return [{
                "id": rid,
                "file_name": "saved_cv.pdf",
                "size_bytes": 1200,
                "extracted_text_redacted": (
                    "Education B.Tech CS. Skills: Python, SQL, FastAPI, Docker, Git. "
                    "Projects: Built REST API serving 250+ users and improved latency by 35%. "
                    "GitHub portfolio link included."
                ),
            }]
        if method == "POST" and table == "student_skills":
            captured["bulk_body"] = json_body
            return json_body
        return []

    monkeypatch.setattr(career, "rest_request", fake_rest)
    monkeypatch.setattr(career, "live_jobs", lambda role: [
        {"title": "Backend Dev", "company_name": "Acme", "url": "https://remotive.com/j/1", "description": "Python SQL Docker Kubernetes"}
    ])
    monkeypatch.setattr(profile, "rest_request", fake_rest)

    app.dependency_overrides[get_current_user] = lambda: _user(STUDENT_ID, "student")
    try:
        client = TestClient(app)
        res = client.post(
            "/api/career/analyze",
            data={"role": "backend", "resume_id": rid, "save_history": "false"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["analyzed_from_saved_resume"] is True
        assert body["is_estimate"] is True
        assert "python" in body["have"]
        assert body["file_meta"]["file_name"] == "saved_cv.pdf"

        bulk_res = client.post(
            "/api/career/profile/skills/bulk",
            json={"skills": ["Python", "python", "  SQL ", "Docker"], "source": "resume"},
        )
        assert bulk_res.status_code == 200
        assert bulk_res.json()["added"] == 3
        assert [row["skill_name"] for row in captured["bulk_body"]] == ["docker", "python", "sql"]
    finally:
        app.dependency_overrides.clear()


def test_hr_opted_in_profile_blocks_withdrawn_and_returns_signed_resume(monkeypatch):
    app_id = str(uuid.uuid4())
    res_id = str(uuid.uuid4())
    state = {"status": "shortlisted"}

    def fake_rest(method, table, *, access_token=None, params=None, json_body=None, prefer=None, use_service_role=False):
        if table == "applications":
            return [{
                "id": app_id,
                "student_id": STUDENT_ID,
                "resume_id": res_id,
                "status": state["status"],
                "match_score": 88,
                "cover_note": "Excited to contribute!",
                "match_reasons_json": [],
            }]
        if table == "student_profiles":
            return [{"branch": "CSE", "degree": "B.Tech", "grad_year": 2027, "cgpa": 8.9, "bio": "Systems builder"}]
        if table == "student_skills":
            return [{"skill_name": "python", "proficiency": "advanced"}]
        if table == "student_projects":
            return [{"title": "AllocIQ", "description": "Matching engine", "tech_stack": ["python"], "repo_url": "https://github.com/u/repo", "live_url": ""}]
        if table == "student_certificates":
            return [{"title": "SQL Cert", "issuer": "Org", "issued_date": "2026-01-01", "credential_url": ""}]
        if table == "resumes":
            return [{"storage_path": f"{STUDENT_ID}/v1.pdf", "file_name": "v1.pdf"}]
        return []

    monkeypatch.setattr(hr, "rest_request", fake_rest)
    monkeypatch.setattr(hr, "storage_signed_url", lambda bucket, path, **kw: "https://storage.example/signed-60s")
    monkeypatch.setattr(auth_mod, "get_current_user", lambda request: _user(HR_ID, "hr", "verified"))
    client = TestClient(app)
    ok = client.get(f"/api/hr/applications/{app_id}/profile")
    assert ok.status_code == 200
    d = ok.json()
    assert d["candidate_ref"] == STUDENT_ID[:8]
    assert d["resume_download_url"] == "https://storage.example/signed-60s"
    assert d["resume_file_name"] == "v1.pdf"
    assert d["skills"][0]["skill_name"] == "python"
    assert "email" not in d and "full_name" not in d

    state["status"] = "withdrawn"
    denied = client.get(f"/api/hr/applications/{app_id}/profile")
    assert denied.status_code == 403


def test_hr_csv_export_neutralizes_formula_injection(monkeypatch):
    job_id = str(uuid.uuid4())

    def fake_rest(method, table, **kw):
        return [{
            "id": str(uuid.uuid4()),
            "student_id": STUDENT_ID,
            "status": "=CMD|' /C calc'!A0",
            "match_score": 77,
            "match_reasons_json": [{"criterion": "+Skills", "points": 45, "max_points": 60}],
            "opted_in_at": "@2026-12-14T10:00:00Z",
        }]

    monkeypatch.setattr(hr, "rest_request", fake_rest)
    monkeypatch.setattr(auth_mod, "get_current_user", lambda request: _user(HR_ID, "hr", "verified"))
    client = TestClient(app)
    res = client.get(f"/api/hr/jobs/{job_id}/applicants/csv")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/csv")
    text = res.text
    assert "'=CMD|" in text
    assert "'+Skills:" in text
    assert "'@2026-12-14" in text


def test_admin_report_patch_and_portfolio_review_delete(monkeypatch):
    report_id = str(uuid.uuid4())
    review_id = str(uuid.uuid4())
    calls: list[tuple[str, str, dict | None]] = []

    def fake_rest(method, table, *, access_token=None, params=None, json_body=None, prefer=None, use_service_role=False):
        calls.append((method, table, params))
        if method == "PATCH" and table == "abuse_reports":
            return [{"id": report_id, "status": json_body["status"]}]
        return []

    monkeypatch.setattr(comms, "rest_request", fake_rest)
    monkeypatch.setattr(portfolio, "rest_request", fake_rest)

    # Student forbidden from admin report moderation
    monkeypatch.setattr(auth_mod, "get_current_user", lambda request: _user(STUDENT_ID, "student"))
    app.dependency_overrides[get_current_user] = lambda: _user(STUDENT_ID, "student")
    try:
        client = TestClient(app)
        assert client.patch(f"/api/admin/reports/{report_id}", json={"status": "resolved"}).status_code == 403
        del_res = client.delete(f"/api/career/reviews/{review_id}")
        assert del_res.status_code == 200
        assert del_res.json()["status"] == "deleted"
        assert ("DELETE", "portfolio_reviews", {"id": f"eq.{review_id}", "user_id": f"eq.{STUDENT_ID}"}) in calls
    finally:
        app.dependency_overrides.clear()

    # Admin can update report status
    monkeypatch.setattr(auth_mod, "get_current_user", lambda request: _user(ADMIN_ID, "admin"))
    client = TestClient(app)
    ok = client.patch(f"/api/admin/reports/{report_id}", json={"status": "resolved"})
    assert ok.status_code == 200
    assert ok.json()["report"]["status"] == "resolved"


def test_vercel_json_declares_permissions_policy_and_security_headers():
    cfg_path = Path(__file__).resolve().parent.parent / "vercel.json"
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    header_rules = cfg.get("headers", [])
    assert header_rules
    flat = {h["key"]: h["value"] for rule in header_rules for h in rule.get("headers", [])}
    assert flat.get("Permissions-Policy") == "camera=(self), microphone=(self), geolocation=()"
    assert flat.get("X-Content-Type-Options") == "nosniff"
    assert flat.get("X-Frame-Options") == "DENY"
    assert flat.get("Referrer-Policy") == "strict-origin-when-cross-origin"


def test_remotive_feed_filters_unrelated_categories_locally(monkeypatch):
    market_data._local_cache.clear()
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    hits = {"n": 0}

    class FakeResp:
        def json(self):
            return {
                "jobs": [
                    {"title": "Remote Office Assistant", "category": "Marketing", "company_name": "M", "url": "https://remotive.com/1", "description": "Admin spreadsheets"},
                    {"title": "Freelance Writer", "category": "Writing", "company_name": "W", "url": "https://remotive.com/2", "description": "Blog posts"},
                    {"title": "Senior Backend Engineer", "category": "Software Development", "company_name": "S", "url": "https://remotive.com/3", "description": "Python FastAPI SQL"},
                ]
            }

        def raise_for_status(self):
            pass

    import httpx
    monkeypatch.setattr(httpx, "get", lambda *a, **kw: (hits.__setitem__("n", hits["n"] + 1) or FakeResp()))

    sw = market_data.fetch_remotive_jobs("software developer")
    assert [j["title"] for j in sw] == ["Senior Backend Engineer"]
    # Second role query reuses single shared remotive:feed cache (<= 4 req/day total)
    py = market_data.fetch_remotive_jobs("backend engineer")
    assert [j["title"] for j in py] == ["Senior Backend Engineer"]
    assert hits["n"] == 1

    # Single incidental description keyword ("data") must NOT match an unrelated role
    da_jobs = market_data._filter_and_rank_jobs(
        [
            {"title": "Tech Lead Rails Engineer", "category": "Software Development", "description": "Build web apps handling customer data"},
            {"title": "Data Analyst", "category": "Data", "description": "SQL Tableau dashboards"},
        ],
        "data analyst",
    )
    assert [j["title"] for j in da_jobs] == ["Data Analyst"]


def test_unknown_api_path_returns_404_not_spa_html():
    client = TestClient(app)
    res = client.get("/api/does-not-exist")
    assert res.status_code == 404
    assert "application/json" in res.headers.get("content-type", "")

