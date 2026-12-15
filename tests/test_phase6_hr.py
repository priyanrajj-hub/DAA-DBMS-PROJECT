"""Phase 6 tests: bias-free ranker invariance and verified-HR access control."""
from __future__ import annotations

import httpx
from fastapi.testclient import TestClient

from api.main import app
from core.career.applicant_ranker import DECISION_POLICY, rank_applicant
from tests.test_phase1_auth_security import HR_ID, STUDENT_ID, TEST_SUPABASE_URL, _make_es256_pair, _sign_token


def test_ranker_is_strictly_invariant_to_protected_traits():
    job = {
        "required_skills": ["python", "sql", "docker"],
        "description": "Backend engineering role",
        "min_cgpa": 7.5,
    }
    cand_a = {
        "name": "Alice Smith",
        "email": "alice@elite.edu",
        "gender": "F",
        "photo_url": "https://img.example/a.jpg",
        "age": 21,
        "college_brand": "Tier 1",
        "skills": ["python", "sql"],
        "projects": [{"title": "API", "description": "Built dockerized python api", "tech_stack": ["docker", "python"]}],
        "certificates": [{"title": "AWS"}],
        "cgpa": 8.4,
    }
    cand_b = {
        "name": "Ravi Kumar",
        "email": "ravi@local.edu",
        "gender": "M",
        "photo_url": "https://img.example/b.jpg",
        "age": 26,
        "college_brand": "Tier 3",
        "skills": ["python", "sql"],
        "projects": [{"title": "API", "description": "Built dockerized python api", "tech_stack": ["docker", "python"]}],
        "certificates": [{"title": "AWS"}],
        "cgpa": 8.4,
    }
    ra = rank_applicant(job, cand_a)
    rb = rank_applicant(job, cand_b)
    assert ra == rb
    assert ra["score"] == 92  # 60 skills + 20 project (10 + 2*5) + 2 cert + 10 cgpa
    assert ra["decision_policy"] == DECISION_POLICY
    assert "gender" in ra["excluded_protected_traits"]


def test_hr_workspace_blocks_students_and_unverified_hr(monkeypatch):
    es_priv, es_jwk = _make_es256_pair()
    unverified_hr = "44444444-4444-4444-8444-444444444444"
    profiles = {
        STUDENT_ID: {"id": STUDENT_ID, "role": "student", "hr_status": "none", "full_name": "S", "company_name": "", "headline": "", "portfolio_url": "", "github_url": "", "email_visible": False, "ai_consent": False, "ai_consent_at": None},
        unverified_hr: {"id": unverified_hr, "role": "hr", "hr_status": "pending", "full_name": "Pending", "company_name": "Co", "headline": "", "portfolio_url": "", "github_url": "", "email_visible": False, "ai_consent": False, "ai_consent_at": None},
        HR_ID: {"id": HR_ID, "role": "hr", "hr_status": "verified", "full_name": "HR", "company_name": "Acme", "headline": "", "portfolio_url": "", "github_url": "", "email_visible": False, "ai_consent": False, "ai_consent_at": None},
    }

    class R:
        def __init__(self, code, data):
            self.status_code = code
            self._data = data
            self.content = b"ok"
        def json(self): return self._data
        def raise_for_status(self): pass

    monkeypatch.setenv("AUTH_MODE", "supabase")
    monkeypatch.setenv("SUPABASE_URL", TEST_SUPABASE_URL)
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon")
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)

    monkeypatch.setattr(
        httpx,
        "get",
        lambda url, *a, **kw: R(200, {"keys": [es_jwk]}) if "jwks" in url else R(200, [profiles[kw["params"]["id"][3:]]]),
    )
    monkeypatch.setattr(httpx, "request", lambda m, u, *a, **kw: R(200, []))

    stu_hdr = {"Authorization": f"Bearer {_sign_token(es_priv, 'ES256', 'es-kid-1', STUDENT_ID)}"}
    pend_hdr = {"Authorization": f"Bearer {_sign_token(es_priv, 'ES256', 'es-kid-1', unverified_hr)}"}
    ok_hdr = {"Authorization": f"Bearer {_sign_token(es_priv, 'ES256', 'es-kid-1', HR_ID)}"}

    with TestClient(app) as client:
        assert client.get("/api/hr/jobs", headers=stu_hdr).status_code == 403
        assert client.get("/api/hr/jobs", headers=pend_hdr).status_code == 403
        assert client.post("/api/hr/jobs", headers=pend_hdr, json={"company_name": "Co", "title": "Eng", "description": "Valid description here"}).status_code == 403
        assert client.get("/api/hr/jobs", headers=ok_hdr).status_code == 200
