"""Phase 12 tests: multi-source live market job feeds (Jobicy, Arbeitnow, Remotive), dedup, and /api/public/live-jobs."""
from __future__ import annotations

from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from api.main import app
from api.routes import career as career_route
from core.career import market_data


def _mock_cache(monkeypatch):
    store: dict[str, object] = {}
    monkeypatch.setattr(market_data, "_cache_get", lambda k: store.get(k))
    monkeypatch.setattr(market_data, "_cache_set", lambda k, _src, payload, _ttl, _attr: store.__setitem__(k, payload))
    return store


def test_fetch_jobicy_and_arbeitnow_parse_and_cache(monkeypatch):
    _mock_cache(monkeypatch)
    calls: list[str] = []

    def fake_get(url, **_kw):
        calls.append(url)
        resp = MagicMock()
        resp.status_code = 200
        resp.raise_for_status.return_value = None
        if "jobicy.com" in url:
            resp.json.return_value = {
                "jobs": [
                    {
                        "id": "j1",
                        "jobTitle": "Senior Backend Engineer &amp; Architect",
                        "companyName": "Acme &amp; Co",
                        "companyLogo": "https://cdn.example.com/acme.png",
                        "jobGeo": "USA",
                        "jobIndustry": ["Engineering"],
                        "jobType": ["Full-Time"],
                        "jobDescription": "<p>Python, PostgreSQL &amp; Docker required.</p>",
                        "salaryMin": 120000,
                        "salaryMax": 160000,
                        "salaryCurrency": "USD",
                        "url": "https://jobicy.com/jobs/1-backend",
                    },
                    {
                        "id": "bad",
                        "jobTitle": "Insecure URL Job",
                        "companyName": "Bad",
                        "url": "http://insecure.example/job",
                    },
                ]
            }
        elif "arbeitnow.com" in url:
            resp.json.return_value = {
                "data": [
                    {
                        "title": "Python Software Engineer",
                        "company_name": "EuroTech",
                        "location": "Berlin",
                        "remote": True,
                        "tags": ["Python", "Backend"],
                        "description": "<p>FastAPI, SQL, Kubernetes</p>",
                        "url": "https://www.arbeitnow.com/jobs/eurotech/python-1",
                        "created_at": 1730000000,
                    },
                    {
                        "title": "Office Manager",
                        "company_name": "BizCo",
                        "location": "Munich",
                        "remote": False,
                        "tags": ["Admin"],
                        "description": "Coordinate facilities",
                        "url": "https://www.arbeitnow.com/jobs/bizco/office-2",
                    },
                ]
            }
        return resp

    monkeypatch.setattr(market_data.httpx, "get", fake_get)

    j_first = market_data.fetch_jobicy_jobs("backend")
    assert len(j_first) == 1
    assert j_first[0]["title"] == "Senior Backend Engineer & Architect"
    assert j_first[0]["company_name"] == "Acme & Co"
    assert j_first[0]["salary"] == "USD 120,000–160,000"
    assert j_first[0]["source"] == "jobicy"

    j_cached = market_data.fetch_jobicy_jobs("backend")
    assert len(j_cached) == 1
    assert sum(1 for u in calls if "jobicy.com" in u) == 2  # engineering + data-science once

    a_jobs = market_data.fetch_arbeitnow_jobs("python")
    assert len(a_jobs) == 1
    assert a_jobs[0]["company_name"] == "EuroTech"
    assert a_jobs[0]["remote"] is True


def test_fetch_live_market_jobs_dedups_and_filters(monkeypatch):
    dup = {"title": "Backend Engineer", "company_name": "Acme", "url": "https://jobicy.com/1", "description": "Python SQL", "remote": True, "source": "jobicy"}
    dup2 = {"title": "Backend Engineer", "company_name": "Acme", "url": "https://remotive.com/1", "description": "Python SQL", "remote": True, "source": "remotive"}
    onsite = {"title": "Backend Engineer", "company_name": "Corp", "url": "https://www.arbeitnow.com/2", "description": "Java Docker", "remote": False, "source": "arbeitnow"}

    monkeypatch.setattr(market_data, "fetch_jobicy_jobs", lambda _r: [dup])
    monkeypatch.setattr(market_data, "fetch_remotive_jobs", lambda _r: [dup2])
    monkeypatch.setattr(market_data, "fetch_arbeitnow_jobs", lambda _r: [onsite])

    jobs, counts, pool = market_data.fetch_live_market_jobs("backend")
    assert pool == 2  # duplicate (title, company) collapsed
    assert counts == {"remotive": 1, "jobicy": 1, "arbeitnow": 1}
    assert len(jobs) == 2

    rem_only, _, _ = market_data.fetch_live_market_jobs("backend", remote_only=True)
    assert len(rem_only) == 1 and rem_only[0]["source"] == "jobicy"

    arb_only, _, _ = market_data.fetch_live_market_jobs("backend", source="arbeitnow")
    assert len(arb_only) == 1 and arb_only[0]["company_name"] == "Corp"


def test_public_live_jobs_endpoint(monkeypatch):
    monkeypatch.setattr(career_route, "enforce_rate_limit", lambda *_a, **_kw: None)
    monkeypatch.setattr(
        career_route,
        "fetch_live_market_jobs",
        lambda *_a, **_kw: (
            [{
                "title": "Software Engineer",
                "company_name": "GitLab",
                "company_logo": "https://cdn.example.com/gl.png",
                "location": "Remote",
                "remote": True,
                "salary": "USD 130,000–170,000",
                "tags": ["Python", "Go"],
                "source": "jobicy",
                "url": "https://jobicy.com/jobs/gitlab",
                "description": "Build CI/CD features",
            }],
            {"remotive": 12, "jobicy": 90, "arbeitnow": 300},
            395,
        ),
    )

    client = TestClient(app)
    res = client.get("/api/public/live-jobs?role=software&remote_only=true&limit=10")
    assert res.status_code == 200
    body = res.json()
    assert body["total_pool_size"] == 395
    assert body["source_counts"]["arbeitnow"] == 300
    assert body["jobs"][0]["url"].startswith("https://")
    assert len(body["attributions"]) == 3


def test_compute_skill_gaps_includes_multi_source_counts(monkeypatch):
    monkeypatch.setattr(
        market_data,
        "fetch_live_market_jobs",
        lambda _r: (
            [
                {"title": "Data Engineer", "description": "Python SQL Spark Docker", "source": "jobicy", "url": "https://jobicy.com/a"},
                {"title": "Data Engineer", "description": "Python SQL Airflow", "source": "arbeitnow", "url": "https://www.arbeitnow.com/b"},
            ],
            {"remotive": 10, "jobicy": 50, "arbeitnow": 200},
            255,
        ),
    )
    monkeypatch.setattr(market_data, "fetch_adzuna_india_jobs", lambda _r: ([], False))
    monkeypatch.setattr(market_data, "fetch_esco_skills_for_role", lambda _r: ["data pipelines"])

    res = market_data.compute_skill_gaps("data engineer", {"python"})
    assert res["sample_size"] == 2
    assert res["jobicy_count"] == 1
    assert res["arbeitnow_count"] == 1
    assert res["remotive_count"] == 0
    assert "python" in res["have"]
    assert any(a["name"] == "Jobicy" for a in res["attributions"])
    assert any(a["name"] == "Arbeitnow" for a in res["attributions"])
