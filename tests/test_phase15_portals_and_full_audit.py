"""Phase 15 tests: 5-portal role RBAC (`professor`, `principal`) + full Phases 1–14 OpenAPI route inventory audit."""
from __future__ import annotations

import uuid

from fastapi.testclient import TestClient

from api.main import app
from api.routes import adaptive_ai as ai_route
from api.routes import interview_repo as repo_route
from api.schemas import AdminSetRoleRequest
from core import auth as auth_mod


def _fake_user(role: str = "student") -> auth_mod.AuthUser:
    return auth_mod.AuthUser(
        user_id=str(uuid.uuid4()),
        email=f"{role}@college.edu",
        role=role,
        hr_status="verified" if role == "hr" else "none",
        full_name=f"Test {role}",
        company_name="Acme" if role == "hr" else "",
        headline="",
        portfolio_url="",
        github_url="",
        email_visible=False,
        ai_consent=False,
        ai_consent_at=None,
        access_token="tok-fake",
    )


def test_admin_set_role_schema_accepts_all_portal_roles():
    for role in ("student", "hr", "trainer", "coordinator", "placement_officer", "professor", "principal", "admin"):
        req = AdminSetRoleRequest(role=role)
        assert req.role == role

    try:
        AdminSetRoleRequest(role="dean_invalid")
        assert False, "Expected validation error for unsupported role"
    except Exception:
        pass


def test_professor_and_principal_have_staff_access_while_student_is_blocked(monkeypatch):
    client = TestClient(app)
    cfg_id = str(uuid.uuid4())

    def _fake_rest(method, path, *a, **kw):
        if "ai_interview_configs" in path and method == "GET":
            return [{"id": cfg_id, "shortlist_cutoff": 70, "company_name": "Demo", "role_title": "SDE"}]
        return []

    monkeypatch.setattr(repo_route, "rest_request", _fake_rest)
    monkeypatch.setattr(ai_route, "rest_request", _fake_rest)
    hdr = {"Authorization": "Bearer fake"}

    for role in ("professor", "principal", "trainer", "coordinator", "placement_officer", "admin"):
        u = _fake_user(role)
        monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, _u=u, **_kw: _u)
        assert client.get("/api/staff/experiences", headers=hdr).status_code == 200
        assert client.get("/api/staff/experiences/reports", headers=hdr).status_code == 200
        assert client.get(f"/api/staff/ai-interview/configs/{cfg_id}/analytics", headers=hdr).status_code == 200

    student = _fake_user("student")
    monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, **_kw: student)
    assert client.get("/api/staff/experiences", headers=hdr).status_code == 403
    assert client.get("/api/staff/experiences/reports", headers=hdr).status_code == 403
    assert client.get(f"/api/staff/ai-interview/configs/{cfg_id}/analytics", headers=hdr).status_code == 403
    assert client.get("/api/admin/users", headers=hdr).status_code == 403
    assert client.get("/api/hr/jobs", headers=hdr).status_code == 403


def test_unauthenticated_requests_blocked_on_protected_routes():
    client = TestClient(app)
    app.dependency_overrides.clear()
    cfg_id = str(uuid.uuid4())
    for method, path in [
        ("GET", "/api/staff/experiences"),
        ("GET", "/api/staff/experiences/reports"),
        ("GET", f"/api/staff/ai-interview/configs/{cfg_id}/analytics"),
        ("GET", "/api/admin/users"),
        ("GET", "/api/admin/audit-log"),
        ("GET", "/api/hr/jobs"),
        ("GET", "/api/career/ats/history"),
        ("GET", "/api/experiences"),
        ("GET", "/api/ai-interview/configs"),
    ]:
        res = client.request(method, path)
        assert res.status_code == 401, f"Expected 401 for {method} {path}, got {res.status_code}"


def test_full_phases_1_to_14_route_inventory_mounted():
    paths = app.openapi()["paths"]
    mounted = {
        (method.upper(), path)
        for path, info in paths.items()
        for method in info.keys()
    }

    expected = [
        # Core DAA/DBMS engine
        ("GET", "/api/health"),
        ("GET", "/api/dashboard"),
        ("POST", "/api/matching/run"),
        ("GET", "/api/matching/compare"),
        ("POST", "/api/sql/execute"),
        ("POST", "/api/overrides/move"),
        # Public live job feeds (Phase 12)
        ("GET", "/api/public/remote-jobs"),
        ("GET", "/api/public/live-jobs"),
        # ATS, LinkedIn PDF audit & profile (Phases 2, 3, 11)
        ("POST", "/api/career/analyze"),
        ("GET", "/api/career/ats/history"),
        ("POST", "/api/career/linkedin/audit"),
        ("GET", "/api/career/profile"),
        ("POST", "/api/career/profile/skills/bulk"),
        # Skill Roadmap & Portfolio/GitHub (Phases 4, 5)
        ("GET", "/api/career/gaps"),
        ("POST", "/api/career/roadmap"),
        ("POST", "/api/career/review/portfolio"),
        ("POST", "/api/career/review/github"),
        # HR workspace, Candidate Scan, Call & Email (Phases 6, 7, 10, 11)
        ("GET", "/api/hr/jobs"),
        ("POST", "/api/hr/jobs"),
        ("POST", "/api/hr/applications/{app_id}/scan"),
        ("POST", "/api/hr/applications/{app_id}/call-notify"),
        ("POST", "/api/hr/applications/{app_id}/email"),
        ("GET", "/api/hr/assessments"),
        # Admin RBAC (Phases 1, 15)
        ("GET", "/api/admin/users"),
        ("PATCH", "/api/admin/users/{target_user_id}/role"),
        ("GET", "/api/admin/audit-log"),
        # SAH Problem 14.008 (Phases 13, 14)
        ("GET", "/api/experiences"),
        ("POST", "/api/experiences"),
        ("POST", "/api/experiences/ask"),
        ("POST", "/api/experiences/practice-eval"),
        ("GET", "/api/staff/experiences"),
        ("GET", "/api/staff/experiences/reports"),
        # SAH Problem 14.009 (Phases 13, 14)
        ("GET", "/api/ai-interview/configs"),
        ("POST", "/api/ai-interview/sessions/start"),
        ("POST", "/api/ai-interview/sessions/{session_id}/answer"),
        ("GET", "/api/ai-interview/sessions/{session_id}"),
        ("GET", "/api/staff/ai-interview/configs/{cfg_id}/analytics"),
    ]
    missing = [pair for pair in expected if pair not in mounted]
    assert not missing, f"Missing expected routes across Phases 1–14: {missing}"
    assert len(paths) >= 140
