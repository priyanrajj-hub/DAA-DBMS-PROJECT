"""Phase 4 tests: market data caching, attribution, optional Adzuna India, verified resources, and weekly plans."""
from __future__ import annotations

import httpx

from core.career import market_data


def test_skill_gap_attributions_caching_and_no_adzuna_graceful(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.delenv("ADZUNA_APP_ID", raising=False)
    monkeypatch.delenv("ADZUNA_APP_KEY", raising=False)
    market_data._local_cache.clear()

    hits = {"remotive": 0, "esco": 0}

    class FakeResp:
        def __init__(self, payload):
            self._payload = payload

        def json(self):
            return self._payload

        def raise_for_status(self):
            pass

    def fake_get(url: str, *args, **kwargs):
        if "remotive.com" in url:
            hits["remotive"] += 1
            return FakeResp({
                "jobs": [
                    {"title": "Backend Engineer", "company_name": "A", "url": "https://remotive.com/job/1", "description": "python sql docker kubernetes"},
                    {"title": "API Developer", "company_name": "B", "url": "https://remotive.com/job/2", "description": "python postgresql docker"},
                    {"title": "Unsafe Link Job", "company_name": "C", "url": "http://bad.example/job/3", "description": "python"},
                ]
            })
        if "jobicy.com" in url:
            return FakeResp({"jobs": []})
        if "arbeitnow.com" in url:
            return FakeResp({"data": []})
        if "ec.europa.eu/esco" in url:
            hits["esco"] += 1
            return FakeResp({"_embedded": {"results": [{"title": "containerisation"}]}})
        raise AssertionError(f"Unexpected call to {url}")

    monkeypatch.setattr(httpx, "get", fake_get)

    res1 = market_data.compute_skill_gaps("backend developer", {"python"})
    assert res1["sample_size"] == 2  # http:// job excluded
    assert "python" in res1["have"]
    gap_skills = [g["skill"] for g in res1["gaps"]]
    assert "docker" in gap_skills
    docker_gap = next(g for g in res1["gaps"] if g["skill"] == "docker")
    assert docker_gap["demand_pct"] == 100
    assert docker_gap["sample_size"] == 2
    assert docker_gap["resource"]["url"].startswith("https://")
    assert docker_gap["resource"]["is_free"] is True
    assert "Disabled" in res1["india_source_status"]

    attr_names = {a["name"] for a in res1["attributions"]}
    assert "Remotive" in attr_names
    assert any("O*NET" in n for n in attr_names)
    assert any("ESCO" in n for n in attr_names)

    # Second call MUST hit cache (Remotive guideline <= 4/day)
    market_data.compute_skill_gaps("backend developer", {"python"})
    assert hits["remotive"] == 1
    assert hits["esco"] == 1

    # Weekly plan distributes skills evenly with verified HTTPS resources
    plan = market_data.build_weekly_plan(res1["gaps"], weeks=4)
    assert len(plan) >= 2
    assert all(1 <= t["week_no"] <= 4 for t in plan)
    assert all(t["resource_url"].startswith("https://") for t in plan)
    assert all(t["is_free"] is True for t in plan)
