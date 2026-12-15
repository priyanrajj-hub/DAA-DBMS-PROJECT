"""Phase 1 tests: Supabase JWT verification, RBAC, rate limiting, CORS, and locked-down routes."""
from __future__ import annotations

import base64
import json
import time
from typing import Any

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi.testclient import TestClient

from api.main import app
from core import auth as auth_mod
from core.career import market_data
from core.config import get_auth_mode

TEST_SUPABASE_URL = "https://example.supabase.co"
STUDENT_ID = "11111111-1111-4111-8111-111111111111"
HR_ID = "33333333-3333-4333-8333-333333333333"
ADMIN_ID = "55555555-5555-4555-8555-555555555555"


def _int_to_b64url(val: int, length: int) -> str:
    return base64.urlsafe_b64encode(val.to_bytes(length, "big")).rstrip(b"=").decode("ascii")


def _make_es256_pair() -> tuple[Any, dict[str, Any]]:
    priv = ec.generate_private_key(ec.SECP256R1())
    nums = priv.public_key().public_numbers()
    jwk = {
        "kty": "EC",
        "crv": "P-256",
        "alg": "ES256",
        "use": "sig",
        "kid": "es-kid-1",
        "x": _int_to_b64url(nums.x, 32),
        "y": _int_to_b64url(nums.y, 32),
    }
    return priv, jwk


def _make_rs256_pair() -> tuple[Any, dict[str, Any]]:
    priv = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    nums = priv.public_key().public_numbers()
    n_bytes = (nums.n.bit_length() + 7) // 8
    e_bytes = (nums.e.bit_length() + 7) // 8
    jwk = {
        "kty": "RSA",
        "alg": "RS256",
        "use": "sig",
        "kid": "rs-kid-1",
        "n": _int_to_b64url(nums.n, n_bytes),
        "e": _int_to_b64url(nums.e, e_bytes),
    }
    return priv, jwk


def _sign_token(
    priv_key: Any,
    alg: str,
    kid: str | None,
    sub: str,
    *,
    aud: str = "authenticated",
    iss: str = f"{TEST_SUPABASE_URL}/auth/v1",
    exp_offset: int = 3600,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    now = int(time.time())
    payload: dict[str, Any] = {
        "sub": sub,
        "aud": aud,
        "iss": iss,
        "iat": now,
        "exp": now + exp_offset,
        "email": f"{sub[:8]}@example.edu",
    }
    if extra_claims:
        payload.update(extra_claims)
    headers = {"kid": kid} if kid else None
    return jwt.encode(payload, priv_key, algorithm=alg, headers=headers)


class _FakeResponse:
    def __init__(self, status_code: int, payload: Any):
        self.status_code = status_code
        self._payload = payload

    def json(self) -> Any:
        return self._payload

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("err", request=httpx.Request("GET", "https://x"), response=httpx.Response(self.status_code))


@pytest.fixture
def supabase_env(monkeypatch):
    es_priv, es_jwk = _make_es256_pair()
    rs_priv, rs_jwk = _make_rs256_pair()
    jwks_calls = {"count": 0}
    gemini_calls = {"count": 0}

    profiles_db: dict[str, dict[str, Any]] = {
        STUDENT_ID: {
            "id": STUDENT_ID,
            "role": "student",
            "hr_status": "none",
            "full_name": "Student One",
            "company_name": "",
            "headline": "",
            "portfolio_url": "",
            "github_url": "",
            "email_visible": False,
            "ai_consent": False,
            "ai_consent_at": None,
        },
        HR_ID: {
            "id": HR_ID,
            "role": "hr",
            "hr_status": "verified",
            "full_name": "HR One",
            "company_name": "Acme",
            "headline": "Campus Recruiter",
            "portfolio_url": "",
            "github_url": "",
            "email_visible": False,
            "ai_consent": False,
            "ai_consent_at": None,
        },
        ADMIN_ID: {
            "id": ADMIN_ID,
            "role": "admin",
            "hr_status": "none",
            "full_name": "Admin One",
            "company_name": "",
            "headline": "",
            "portfolio_url": "",
            "github_url": "",
            "email_visible": False,
            "ai_consent": True,
            "ai_consent_at": "2026-12-01T00:00:00Z",
        },
    }

    monkeypatch.setenv("AUTH_MODE", "supabase")
    monkeypatch.setenv("SUPABASE_URL", TEST_SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_ANON_KEY", "test-anon-key")
    monkeypatch.setenv("SUPABASE_JWT_SECRET", "super-secret-test-hs256-key-32bytes!")
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    def fake_get(url: str, *args, **kwargs):
        if url.endswith("/.well-known/jwks.json"):
            jwks_calls["count"] += 1
            return _FakeResponse(200, {"keys": [es_jwk, rs_jwk]})
        if url.endswith("/rest/v1/profiles"):
            params = kwargs.get("params") or {}
            id_filter = params.get("id", "")
            if id_filter.startswith("eq."):
                uid = id_filter[3:]
                return _FakeResponse(200, [profiles_db[uid]] if uid in profiles_db else [])
            return _FakeResponse(200, list(profiles_db.values()))
        if url.endswith("/rest/v1/career_audit_log"):
            return _FakeResponse(200, [{"id": 1, "actor_role": "admin", "action": "SET_USER_ROLE", "entity_type": "profiles", "entity_id": HR_ID, "detail": {}, "created_at": "2026-12-14T00:00:00Z"}])
        if "jobicy.com" in url:
            return _FakeResponse(200, {"jobs": []})
        if "arbeitnow.com" in url:
            return _FakeResponse(200, {"data": []})
        if url.startswith("https://remotive.com/api/remote-jobs"):
            return _FakeResponse(
                200,
                {
                    "jobs": [
                        {
                            "title": "Python Engineer",
                            "company_name": "GoodCo",
                            "url": "https://remotive.com/remote-jobs/python-eng",
                            "description": "<p>Need python sql docker</p>",
                        },
                        {
                            "title": "Unsafe Job",
                            "company_name": "BadCo",
                            "url": "javascript:alert(1)",
                            "description": "<p>Need python</p>",
                        },
                    ]
                },
            )
        raise AssertionError(f"Unexpected httpx.get URL: {url}")

    def fake_post(url: str, *args, **kwargs):
        if "generativelanguage.googleapis.com" in url:
            gemini_calls["count"] += 1
            return _FakeResponse(200, {"candidates": [{"content": {"parts": [{"text": "AI feedback"}]}}]})
        if url.endswith("/rest/v1/rpc/request_hr_verification"):
            return _FakeResponse(200, {**profiles_db[STUDENT_ID], "hr_status": "pending", "company_name": kwargs["json"]["p_company_name"]})
        if url.endswith("/rest/v1/rpc/admin_set_user_role"):
            target = kwargs["json"]["p_target_user"]
            new_role = kwargs["json"]["p_new_role"]
            return _FakeResponse(200, {**profiles_db.get(target, profiles_db[STUDENT_ID]), "role": new_role, "hr_status": "verified" if new_role == "hr" else "none"})
        raise AssertionError(f"Unexpected httpx.post URL: {url}")

    monkeypatch.setattr(httpx, "get", fake_get)
    monkeypatch.setattr(httpx, "post", fake_post)
    market_data._local_cache.clear()
    return {
        "es_priv": es_priv,
        "rs_priv": rs_priv,
        "profiles": profiles_db,
        "jwks_calls": jwks_calls,
        "gemini_calls": gemini_calls,
    }


def test_vercel_always_forces_supabase_auth_mode(monkeypatch):
    monkeypatch.setenv("AUTH_MODE", "local_demo")
    monkeypatch.setenv("VERCEL", "1")
    assert get_auth_mode() == "supabase"

    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setenv("VERCEL_ENV", "production")
    assert get_auth_mode() == "supabase"


def test_jwt_verification_algorithms_and_rejections(supabase_env):
    # Valid ES256 and RS256 via JWKS, valid HS256 via secret
    es_tok = _sign_token(supabase_env["es_priv"], "ES256", "es-kid-1", STUDENT_ID)
    rs_tok = _sign_token(supabase_env["rs_priv"], "RS256", "rs-kid-1", HR_ID)
    hs_tok = _sign_token("super-secret-test-hs256-key-32bytes!", "HS256", None, ADMIN_ID)
    assert auth_mod.verify_supabase_jwt(es_tok)["sub"] == STUDENT_ID
    assert auth_mod.verify_supabase_jwt(rs_tok)["sub"] == HR_ID
    assert auth_mod.verify_supabase_jwt(hs_tok)["sub"] == ADMIN_ID
    # JWKS cached after first lookup
    assert supabase_env["jwks_calls"]["count"] == 1

    # Expired, wrong aud, wrong iss, tampered signature, unknown kid, alg=none
    bad_cases = [
        _sign_token(supabase_env["es_priv"], "ES256", "es-kid-1", STUDENT_ID, exp_offset=-30),
        _sign_token(supabase_env["es_priv"], "ES256", "es-kid-1", STUDENT_ID, aud="anon"),
        _sign_token(supabase_env["es_priv"], "ES256", "es-kid-1", STUDENT_ID, iss="https://evil.example/auth/v1"),
        es_tok[:-4] + ("AAAA" if not es_tok.endswith("AAAA") else "BBBB"),
        _sign_token(supabase_env["es_priv"], "ES256", "unknown-kid", STUDENT_ID),
        base64.urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
        + "."
        + base64.urlsafe_b64encode(json.dumps({"sub": STUDENT_ID, "aud": "authenticated", "exp": int(time.time()) + 300}).encode()).rstrip(b"=").decode()
        + ".",
    ]
    for tok in bad_cases:
        with pytest.raises(Exception) as exc_info:
            auth_mod.verify_supabase_jwt(tok)
        assert getattr(exc_info.value, "status_code", None) == 401


def test_role_comes_from_db_never_jwt_metadata_and_admin_endpoints_enforced(supabase_env):
    # Student token claims role=admin in user_metadata — backend MUST ignore it and read profiles.role='student'
    spoofed_student_tok = _sign_token(
        supabase_env["es_priv"],
        "ES256",
        "es-kid-1",
        STUDENT_ID,
        extra_claims={"user_metadata": {"role": "admin"}, "app_metadata": {"role": "admin"}},
    )
    hr_tok = _sign_token(supabase_env["es_priv"], "ES256", "es-kid-1", HR_ID)
    admin_tok = _sign_token(supabase_env["es_priv"], "ES256", "es-kid-1", ADMIN_ID)

    with TestClient(app) as client:
        # Anonymous blocked on /api/career/me and /api/admin/*
        assert client.get("/api/career/me").status_code == 401
        assert client.get("/api/admin/users").status_code == 401

        me = client.get("/api/career/me", headers={"Authorization": f"Bearer {spoofed_student_tok}"})
        assert me.status_code == 200
        assert me.json()["user"]["role"] == "student"
        assert me.headers.get("cache-control") == "no-store"

        # Student & HR blocked from admin routes
        for tok in (spoofed_student_tok, hr_tok):
            hdr = {"Authorization": f"Bearer {tok}"}
            assert client.get("/api/admin/users", headers=hdr).status_code == 403
            assert client.get("/api/admin/audit-log", headers=hdr).status_code == 403
            assert client.patch(f"/api/admin/users/{HR_ID}/role", headers=hdr, json={"role": "admin"}).status_code == 403

        # Student can request HR verification (status pending)
        req_hr = client.post(
            "/api/career/request-hr",
            headers={"Authorization": f"Bearer {spoofed_student_tok}"},
            json={"company_name": "Acme Hiring"},
        )
        assert req_hr.status_code == 200
        assert req_hr.json()["profile"]["hr_status"] == "pending"

        # Admin can list users, audit log, and verify HR; cannot self-demote or pass invalid UUID
        admin_hdr = {"Authorization": f"Bearer {admin_tok}"}
        assert client.get("/api/admin/users", headers=admin_hdr).status_code == 200
        assert client.get("/api/admin/audit-log", headers=admin_hdr).status_code == 200
        assert client.patch("/api/admin/users/not-a-uuid/role", headers=admin_hdr, json={"role": "hr"}).status_code == 422
        assert client.patch(f"/api/admin/users/{ADMIN_ID}/role", headers=admin_hdr, json={"role": "student"}).status_code == 400
        ok_role = client.patch(f"/api/admin/users/{STUDENT_ID}/role", headers=admin_hdr, json={"role": "hr"})
        assert ok_role.status_code == 200


def test_career_analyze_auth_rate_limit_consent_and_url_safety(supabase_env, monkeypatch):
    student_tok = _sign_token(supabase_env["es_priv"], "ES256", "es-kid-1", STUDENT_ID)
    hdr = {"Authorization": f"Bearer {student_tok}"}
    resume_txt = (
        "Aarav Student\naarav@college.edu | +91 9876543210 | github.com/aarav\n"
        "Education\nB.Tech Computer Science\nSkills\nPython, SQL, Git, React\n"
        "Projects\nBuilt matching engine improving throughput by 25% and handling 2x load.\n"
    ).encode("utf-8")

    with TestClient(app) as client:
        # Unauthenticated rejected
        assert client.post("/api/career/analyze", files={"resume": ("r.txt", resume_txt, "text/plain")}).status_code == 401

        # Even if GEMINI_API_KEY is configured, ai_consent=False MUST block Gemini call
        monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key")
        res = client.post(
            "/api/career/analyze",
            headers=hdr,
            data={"role": "python developer", "include_ai": "true"},
            files={"resume": ("r.txt", resume_txt, "text/plain")},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["is_estimate"] is True
        assert body["attribution"]["source"] == "Jobicy, Arbeitnow & Remotive"
        assert all(j["url"].startswith("https://") for j in body["jobs"])
        assert len(body["jobs"]) == 1  # javascript: URL stripped
        assert body["review"] is None
        assert "consent" in (body["ai_note"] or "").lower()
        assert supabase_env["gemini_calls"]["count"] == 0

        # Trigger per-user rate limit (10/hour; 1 already consumed -> 9 more pass, 11th returns 429)
        for _ in range(9):
            r = client.post(
                "/api/career/analyze",
                headers=hdr,
                files={"resume": ("r.txt", resume_txt, "text/plain")},
            )
            assert r.status_code == 200
        limited = client.post(
            "/api/career/analyze",
            headers=hdr,
            files={"resume": ("r.txt", resume_txt, "text/plain")},
        )
        assert limited.status_code == 429
        assert limited.headers.get("retry-after")


def test_existing_admin_and_ai_endpoints_locked_down_in_supabase_mode(supabase_env):
    student_tok = _sign_token(supabase_env["es_priv"], "ES256", "es-kid-1", STUDENT_ID)
    stu_hdr = {"Authorization": f"Bearer {student_tok}"}

    admin_endpoints = [
        ("POST", "/api/overrides/move", {"json": {"run_id": 1, "student_id": 1, "target_opening_id": None}}),
        ("POST", "/api/overrides/offer-status", {"json": {"run_id": 1, "student_id": 1, "offer_status": "ACCEPTED"}}),
        ("POST", "/api/overrides/promote-waitlist", {"json": {"kind": "PLACEMENT", "algorithm": "MinCostMaxFlow"}}),
        ("GET", "/api/export/snapshot.json", {}),
        ("GET", "/api/export/csv", {}),
        ("GET", "/api/export/shortlist/1", {}),
        ("GET", "/api/export/report-data", {}),
        ("PUT", "/api/institution", {"json": {"college_name": "X Y", "college_short": "XY", "coordinator_name": "A B", "coordinator_email": "a@b.edu", "academic_cycle": "2027", "gpa_scale": 10.0, "one_offer_policy": "PER_CATEGORY"}}),
        ("POST", "/api/institution/apply-preset", {"json": {"preset_id": "engineering_campus"}}),
        ("POST", "/api/data-studio/preview", {}),
        ("POST", "/api/data-studio/clean-and-load", {}),
        ("POST", "/api/data-studio/reset-synthetic", {}),
        ("POST", "/api/data-studio/load-online", {"json": {"preset_id": "india_campus_2026", "preview_only": True}}),
        ("POST", "/api/openings", {"json": {"org_name": "Acme Co", "kind": "PLACEMENT", "capacity": 2}}),
        ("PATCH", "/api/openings/1/capacity", {"json": {"capacity": 4}}),
        ("POST", "/api/matching/run", {"json": {"kind": "PLACEMENT", "algorithm": "Dinic"}}),
        ("POST", "/api/matching/benchmark/run", {}),
        ("POST", "/api/ai/rag/reindex", {"json": {"mode": "local"}}),
        ("GET", "/api/security/audit-log", {}),
        ("GET", "/api/security/audit-log/csv", {}),
        ("POST", "/api/security/enable-lock", {"json": {"pin": "1234"}}),
        ("POST", "/api/security/disable-lock", {}),
        ("POST", "/api/security/lock", {}),
        ("POST", "/api/security/unlock", {"json": {"pin": "1234"}}),
    ]

    with TestClient(app) as client:
        for method, path, kwargs in admin_endpoints:
            unauth = client.request(method, path, **kwargs)
            assert unauth.status_code == 401, f"{method} {path} should be 401 unauthenticated, got {unauth.status_code}"
            as_student = client.request(method, path, headers=stu_hdr, **kwargs)
            assert as_student.status_code == 403, f"{method} {path} should be 403 for student, got {as_student.status_code}"

        # AI chat/briefing/search require auth in supabase mode, and allow authenticated students
        assert client.post("/api/ai/rag/search", json={"query": "python", "top_k": 3, "prefer_neural": False}).status_code == 401
        ok_search = client.post(
            "/api/ai/rag/search",
            headers=stu_hdr,
            json={"query": "python", "top_k": 3, "prefer_neural": False},
        )
        assert ok_search.status_code == 200

        # Public health returns non-secret auth flags
        h = client.get("/api/health").json()
        assert h["auth_mode"] == "supabase"
        assert h["supabase_configured"] is True

        # CORS rejects unknown origins and permits localhost:5173
        bad_cors = client.options("/api/health", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"})
        assert bad_cors.headers.get("access-control-allow-origin") is None
        good_cors = client.options("/api/health", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "GET"})
        assert good_cors.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_supabase_rate_limit_rpc_enforces_429(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", TEST_SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "srv-test-key")

    def fake_post(url: str, *args, **kwargs):
        assert url.endswith("/rest/v1/rpc/consume_rate_limit")
        return _FakeResponse(200, [{"allowed": False, "remaining": 0, "reset_at": "2099-01-01T00:00:00+00:00"}])

    monkeypatch.setattr(httpx, "post", fake_post)
    from core.rate_limit import enforce_rate_limit

    with pytest.raises(Exception) as exc_info:
        enforce_rate_limit(f"user:{STUDENT_ID}", "career_analyze", 10, 3600)
    assert exc_info.value.status_code == 429
