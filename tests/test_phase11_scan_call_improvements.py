"""Phase 11 tests: contact phone, LinkedIn zero-scrape PDF/URL audit, ATS improvement plan, GitHub profile scan, HR live scan, and call notify."""
from __future__ import annotations

import uuid
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routes import career as career_route
from api.routes import hr as hr_route
from core import auth as auth_mod
from core.career import ats_scorer, candidate_scan, portfolio_reviewer


def _fake_user(role: str = "student", hr_status: str = "none", uid: str | None = None) -> auth_mod.AuthUser:
    return auth_mod.AuthUser(
        user_id=uid or str(uuid.uuid4()),
        email=f"{role}@example.com",
        role=role,
        hr_status=hr_status,
        full_name=f"Test {role.title()}",
        company_name="Acme Corp" if role == "hr" else "",
        headline="",
        portfolio_url="",
        github_url="",
        email_visible=False,
        ai_consent=False,
        ai_consent_at=None,
        access_token="tok-fake",
    )


def test_normalize_contact_phone():
    assert candidate_scan.normalize_contact_phone("") == ""
    assert candidate_scan.normalize_contact_phone("+91 98765-43210") == "+919876543210"
    assert candidate_scan.normalize_contact_phone("(415) 555-0199") == "4155550199"
    with pytest.raises(ValueError):
        candidate_scan.normalize_contact_phone("123")
    with pytest.raises(ValueError):
        candidate_scan.normalize_contact_phone("not-a-phone")


def test_validate_linkedin_profile_url_zero_scrape():
    empty = candidate_scan.validate_linkedin_profile_url("")
    assert empty["status"] == "not_linked"

    bad_host = candidate_scan.validate_linkedin_profile_url("https://evil.example/in/alice")
    assert bad_host["status"] == "invalid_url"

    custom = candidate_scan.validate_linkedin_profile_url("https://www.linkedin.com/in/priyan-raj-dev/")
    assert custom["status"] == "verified_format"
    assert custom["is_custom_slug"] is True
    assert "zero scraping" in custom["note"].lower()

    default_slug = candidate_scan.validate_linkedin_profile_url("https://linkedin.com/in/alice-smith-a1b2c3d4")
    assert default_slug["status"] == "verified_format"
    assert default_slug["is_custom_slug"] is False
    assert any("Customize your LinkedIn" in t for t in default_slug["improvement_tips"])


def test_audit_linkedin_export_and_gaps():
    text = """
    About: Final-year CSE student focused on backend APIs and SQL.
    Experience: Built FastAPI services for 200 users, cutting response latency by 35%.
    Education: B.Tech Computer Science, 2026.
    Top Skills: Python, SQL, FastAPI, Git, Docker, REST.
    Contact: student@example.edu | github.com/student
    """
    jobs = [{"description": "Looking for Python, SQL, Kubernetes, AWS, Docker, FastAPI"}]
    res = candidate_scan.audit_linkedin_export(
        text,
        role="backend engineer",
        linkedin_url="https://www.linkedin.com/in/student-dev",
        jobs=jobs,
    )
    assert res["is_estimate"] is True
    assert "zero scraping" in res["disclaimer"].lower()
    assert 60 <= res["score"] <= 100
    assert "python" in res["skills_found"]
    assert "kubernetes" in res["missing_keywords"]


def test_ats_improvement_plan_grounded_and_capped():
    weak_resume = """
    Jane Student
    Responsible for working on a web app with python.
    Helped with database queries.
    Did testing manually.
    """
    jd = "Required: Python, PostgreSQL, Docker, Kubernetes, FastAPI, React, TypeScript, Testing."
    scored = ats_scorer.score_resume_detailed(weak_resume, role="software engineer", jobs=[], job_description=jd)
    plan = scored["improvement_plan"]
    assert plan["current_score"] == scored["total_score"]
    assert plan["current_score"] <= plan["projected_score"] <= 100
    assert plan["potential_gain"] == plan["projected_score"] - plan["current_score"]
    assert plan["high_count"] >= 2
    assert any("jd skills" in item["title"].lower() for item in plan["items"])
    assert any("weak lead-in" in item["title"].lower() for item in plan["items"])


def test_review_github_profile_mocked(monkeypatch):
    def fake_get(url, **_kw):
        resp = MagicMock()
        resp.status_code = 200
        if url.endswith("/users/octodev"):
            resp.json.return_value = {"login": "octodev", "bio": "Full-stack builder", "public_repos": 8, "followers": 15}
        else:
            resp.json.return_value = [
                {"name": "api", "html_url": "https://github.com/octodev/api", "language": "Python", "stargazers_count": 12, "description": "FastAPI app", "fork": False, "pushed_at": "2026-12-01T00:00:00Z"},
                {"name": "ui", "html_url": "https://github.com/octodev/ui", "language": "TypeScript", "stargazers_count": 4, "description": "React UI", "fork": False, "pushed_at": "2026-12-02T00:00:00Z"},
            ]
        return resp

    monkeypatch.setattr(portfolio_reviewer.httpx, "get", fake_get)
    res = portfolio_reviewer.review_github_profile("https://github.com/octodev")
    assert res["username"] == "octodev"
    assert res["score"] == 100
    assert res["total_stars"] == 16
    assert "Python" in res["top_languages"]


def test_run_live_candidate_scan_aggregates_all_signals(monkeypatch):
    monkeypatch.setattr(
        candidate_scan,
        "review_github_profile",
        lambda _url: {"username": "dev", "score": 85, "public_repos": 6, "total_stars": 10, "top_languages": ["Python"], "findings": [{"label": "Bio", "passed": True, "fix": ""}]},
    )
    monkeypatch.setattr(
        candidate_scan,
        "review_portfolio_url",
        lambda _url: {"score": 80, "summary": {"scores": {"performance": 82}, "broken_links": []}, "findings": []},
    )
    monkeypatch.setattr(
        candidate_scan,
        "fetch_leetcode_stats",
        lambda _u: {"username": "dev", "total_solved": 150, "easy": 80, "medium": 60, "hard": 10},
    )

    res = candidate_scan.run_live_candidate_scan(
        job={"title": "Backend Engineer", "description": "Build APIs in Python and Docker", "required_skills": ["python", "docker", "sql"]},
        connected_accounts={
            "linkedin_url": "https://www.linkedin.com/in/dev-builder",
            "github_url": "https://github.com/dev",
            "portfolio_url": "https://dev.example.com",
            "leetcode_username": "dev",
        },
        resume_text="Built FastAPI microservices in Python and SQL serving 500 requests/sec. Education: B.Tech. Skills: Python, SQL. Projects: API.",
        projects=[],
    )
    assert res["signals_active"] == 5
    assert res["signals_total"] == 5
    assert res["overall_estimate"] is not None
    assert "docker" in res["resume"]["missing_skills"]
    assert res["linkedin"]["status"] == "verified_format"


def test_phase11_routes_auth_and_rbac(monkeypatch):
    client = TestClient(app)
    app_id = str(uuid.uuid4())
    assert client.post("/api/career/linkedin/audit", data={"role": "dev", "profile_text": "short"}).status_code == 401
    assert client.post(f"/api/hr/applications/{app_id}/scan").status_code == 401
    assert client.post(f"/api/hr/applications/{app_id}/call-notify", json={"mode": "webrtc"}).status_code == 401

    student = _fake_user("student", "none")
    orig_get_current_user = auth_mod.get_current_user
    monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, **_kw: student)
    assert client.post(f"/api/hr/applications/{app_id}/scan", headers={"Authorization": "Bearer fake"}).status_code == 403
    assert client.post(
        f"/api/hr/applications/{app_id}/call-notify",
        json={"mode": "webrtc"},
        headers={"Authorization": "Bearer fake"},
    ).status_code == 403

    app.dependency_overrides[orig_get_current_user] = lambda: student
    monkeypatch.setattr(career_route, "enforce_rate_limit", lambda *_a, **_kw: None)
    try:
        too_short = client.post(
            "/api/career/linkedin/audit",
            data={"role": "dev", "profile_text": "too short"},
            headers={"Authorization": "Bearer fake"},
        )
        assert too_short.status_code == 400
    finally:
        app.dependency_overrides.pop(orig_get_current_user, None)

    hr = _fake_user("hr", "verified")
    monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, **_kw: hr)
    monkeypatch.setattr(hr_route, "enforce_rate_limit", lambda *_a, **_kw: None)
    monkeypatch.setattr(hr_route, "create_notification", lambda **_kw: True)
    monkeypatch.setattr(
        hr_route,
        "rest_request",
        lambda *_a, **_kw: [{"id": app_id, "student_id": str(uuid.uuid4()), "status": "shortlisted", "job_postings": {"title": "SWE"}}],
    )
    bad_jitsi = client.post(
        f"/api/hr/applications/{app_id}/call-notify",
        json={"mode": "jitsi", "jitsi_url": "https://evil.example/room"},
        headers={"Authorization": "Bearer fake"},
    )
    assert bad_jitsi.status_code == 400

    ok_call = client.post(
        f"/api/hr/applications/{app_id}/call-notify",
        json={"mode": "jitsi", "jitsi_url": "https://meet.jit.si/allociq-test-room"},
        headers={"Authorization": "Bearer fake"},
    )
    assert ok_call.status_code == 200
    assert ok_call.json()["notified"] is True
