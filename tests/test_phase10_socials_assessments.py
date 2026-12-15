"""Phase 10 tests: social/coding normalizers, live LeetCode GraphQL client, HR email fallback, and assessment security/RBAC."""
from __future__ import annotations

import uuid
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routes import assessments as asm_route
from core import auth as auth_mod
from core.career import leetcode as lc_mod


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


def test_normalize_leetcode_username_variants():
    assert lc_mod.normalize_leetcode_username("") == ""
    assert lc_mod.normalize_leetcode_username("tourist") == "tourist"
    assert lc_mod.normalize_leetcode_username("@Priyan_Raj-01") == "Priyan_Raj-01"
    assert lc_mod.normalize_leetcode_username("https://leetcode.com/u/alice_99/") == "alice_99"
    assert lc_mod.normalize_leetcode_username("https://www.leetcode.com/bob-dev/") == "bob-dev"

    with pytest.raises(ValueError):
        lc_mod.normalize_leetcode_username("https://evil.example/u/alice")
    with pytest.raises(ValueError):
        lc_mod.normalize_leetcode_username("bad user!name")


def test_normalize_instagram_url_variants():
    assert lc_mod.normalize_instagram_url("") == ""
    assert lc_mod.normalize_instagram_url("@allociq.dev") == "https://www.instagram.com/allociq.dev/"
    assert lc_mod.normalize_instagram_url("https://instagram.com/alice_123/") == "https://www.instagram.com/alice_123/"

    with pytest.raises(ValueError):
        lc_mod.normalize_instagram_url("http://instagram.com/alice")
    with pytest.raises(ValueError):
        lc_mod.normalize_instagram_url("https://phishing.example/alice")
    with pytest.raises(ValueError):
        lc_mod.normalize_instagram_url("not a handle!")


def test_normalize_contact_email():
    assert lc_mod.normalize_contact_email("") == ""
    assert lc_mod.normalize_contact_email("  Student@College.Edu ") == "student@college.edu"

    with pytest.raises(ValueError):
        lc_mod.normalize_contact_email("not-an-email")
    with pytest.raises(ValueError):
        lc_mod.normalize_contact_email("a" * 161 + "@x.com")


def test_fetch_leetcode_stats_parses_and_caches(monkeypatch):
    mem_cache: dict[str, dict] = {}
    monkeypatch.setattr(lc_mod, "_cache_get", lambda k: mem_cache.get(k))
    monkeypatch.setattr(lc_mod, "_cache_set", lambda k, _src, payload, _ttl, _note: mem_cache.__setitem__(k, payload))

    fake_resp = MagicMock()
    fake_resp.status_code = 200
    fake_resp.json.return_value = {
        "data": {
            "matchedUser": {
                "username": "alice_dev",
                "profile": {"ranking": 12345, "reputation": 7},
                "submitStatsGlobal": {
                    "acSubmissionNum": [
                        {"difficulty": "All", "count": 210},
                        {"difficulty": "Easy", "count": 100},
                        {"difficulty": "Medium", "count": 90},
                        {"difficulty": "Hard", "count": 20},
                    ]
                },
                "languageProblemCount": [
                    {"languageName": "Python3", "problemsSolved": 180},
                    {"languageName": "C++", "problemsSolved": 30},
                ],
            },
            "userContestRanking": {"rating": 1842.6, "attendedContestsCount": 11, "topPercentage": 6.4},
            "recentAcSubmissionList": [
                {"title": "Two Sum", "titleSlug": "two-sum", "timestamp": "1730000000"},
            ],
        }
    }
    post_calls = []

    def fake_post(url, **kwargs):
        post_calls.append(url)
        return fake_resp

    monkeypatch.setattr(lc_mod.httpx, "post", fake_post)

    first = lc_mod.fetch_leetcode_stats("https://leetcode.com/u/alice_dev/")
    assert first["username"] == "alice_dev"
    assert first["total_solved"] == 210
    assert first["easy"] == 100 and first["medium"] == 90 and first["hard"] == 20
    assert first["contest_rating"] == 1843
    assert first["languages"][0] == {"language": "Python3", "solved": 180}
    assert first["recent_accepted"][0]["url"] == "https://leetcode.com/problems/two-sum/"
    assert first["cached"] is False
    assert len(post_calls) == 1

    second = lc_mod.fetch_leetcode_stats("alice_dev")
    assert second["cached"] is True
    assert len(post_calls) == 1


def test_fetch_leetcode_stats_user_not_found(monkeypatch):
    monkeypatch.setattr(lc_mod, "_cache_get", lambda _k: None)
    fake_resp = MagicMock()
    fake_resp.status_code = 200
    fake_resp.json.return_value = {"data": {"matchedUser": None}}
    monkeypatch.setattr(lc_mod.httpx, "post", lambda *a, **kw: fake_resp)

    with pytest.raises(LookupError):
        lc_mod.fetch_leetcode_stats("no_such_user_xyz")


def test_hr_email_candidate_fallback_when_resend_unset(monkeypatch):
    hr = _fake_user("hr", "verified")
    app_id = str(uuid.uuid4())
    sid = str(uuid.uuid4())
    monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, **_kw: hr)
    monkeypatch.setattr(asm_route, "enforce_rate_limit", lambda *_a, **_kw: None)
    monkeypatch.setattr(asm_route, "send_optional_email", lambda **_kw: (False, "RESEND_API_KEY not configured"))
    notified_calls = []
    monkeypatch.setattr(asm_route, "create_notification", lambda **kw: notified_calls.append(kw) or True)

    def fake_rest(method, path, **kw):
        if path == "applications":
            return [{"id": app_id, "student_id": sid, "status": "shortlisted"}]
        if path == "student_profiles":
            return [{"contact_email": "candidate@example.edu"}]
        return []

    monkeypatch.setattr(asm_route, "rest_request", fake_rest)

    client = TestClient(app)
    res = client.post(
        f"/api/hr/applications/{app_id}/email",
        json={"subject": "Interview Invite", "body": "We would love to speak with you this week."},
        headers={"Authorization": "Bearer fake"},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["email_sent"] is False
    assert data["in_app_notified"] is True
    assert data["to_email"] == "candidate@example.edu"
    assert data["mailto_url"].startswith("mailto:candidate%40example.edu?")
    assert len(notified_calls) == 1


def test_student_take_assessment_never_queries_answer_keys(monkeypatch):
    student = _fake_user("student", "none")
    asm_id = str(uuid.uuid4())
    queried_paths = []
    app.dependency_overrides[auth_mod.get_current_user] = lambda: student

    def fake_rest(method, path, **kw):
        queried_paths.append((path, kw.get("params", {}).get("select")))
        if path == "assessments":
            return [{"id": asm_id, "title": "DSA Test", "description": "", "duration_minutes": 30, "pass_score": 60, "status": "open"}]
        if path == "assessment_questions":
            return [{"id": str(uuid.uuid4()), "order_no": 1, "kind": "mcq", "prompt": "Q?", "options_json": ["A", "B"], "starter_code": "", "language": "text", "external_url": "", "points": 50}]
        return []

    monkeypatch.setattr(asm_route, "rest_request", fake_rest)

    try:
        client = TestClient(app)
        res = client.get(f"/api/career/assessments/{asm_id}/take", headers={"Authorization": "Bearer fake"})
        assert res.status_code == 200
        assert all(p != "assessment_answer_keys" for p, _ in queried_paths)
        assert "correct_option_index" not in str(res.json())
    finally:
        app.dependency_overrides.pop(auth_mod.get_current_user, None)


def test_student_blocked_from_hr_assessment_and_contact_endpoints(monkeypatch):
    student = _fake_user("student", "none")
    monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, **_kw: student)
    client = TestClient(app)
    app_id = str(uuid.uuid4())
    headers = {"Authorization": "Bearer fake"}

    assert client.get("/api/hr/assessments", headers=headers).status_code == 403
    assert client.get(f"/api/hr/applications/{app_id}/leetcode", headers=headers).status_code == 403
    assert client.post(
        f"/api/hr/applications/{app_id}/email",
        json={"subject": "Hi there", "body": "Testing RBAC check."},
        headers=headers,
    ).status_code == 403
    assert client.post(
        "/api/hr/assessments",
        json={
            "title": "Nope",
            "questions": [{"kind": "mcq", "prompt": "Blocked?", "options": ["Yes", "No"], "correct_option_index": 0}],
        },
        headers=headers,
    ).status_code == 403


def test_unauthenticated_phase10_endpoints_require_jwt():
    client = TestClient(app)
    app_id = str(uuid.uuid4())
    assert client.get("/api/career/leetcode/tourist").status_code == 401
    assert client.post("/api/career/profile/leetcode/refresh").status_code == 401
    assert client.get("/api/career/assessments").status_code == 401
    assert client.get("/api/hr/assessments").status_code == 401
    assert client.get(f"/api/hr/applications/{app_id}/leetcode").status_code == 401
