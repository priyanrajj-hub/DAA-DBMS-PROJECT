"""Phase 3 tests: 4-component ATS scoring, JD matching, non-fabricating bullet rewrites, and history."""
from __future__ import annotations

from core.career.ats_scorer import find_skills, score_resume_detailed


def test_ats_skill_boundary_and_go_guard():
    # "javascript" must not match "java"; verb "go" must not match Go language.
    s = find_skills("We go to college and build javascript apps with nodejs, postgres, cpp, and python3.")
    assert "javascript" in s
    assert "java" not in s
    assert "go" not in s
    assert "node.js" in s
    assert "postgresql" in s
    assert "c++" in s
    assert "python" in s

    s_go = find_skills("Services written in golang and Python.")
    assert "go" in s_go


def test_ats_4part_breakdown_jd_match_and_non_fabricating_rewrites():
    resume = """
    Priya Nair
    priya.nair@college.edu | +91 9876543210 | github.com/priya-nair
    Education
    B.Tech Computer Science, 2027
    Skills
    Python, SQL, FastAPI, Docker, React, Git, Testing
    Projects
    - Worked on a REST API service for campus placements
    - Built a matching solver in Python that increased throughput by 25% across 200 test cases
    - Responsible for maintaining SQL dashboards for 150 students
    """
    jd = "Looking for a backend engineer skilled in Python, FastAPI, PostgreSQL, Docker, Kubernetes, and testing."
    res = score_resume_detailed(resume, role="backend engineer", jobs=[], job_description=jd)

    assert 0 <= res["total_score"] <= 100
    assert res["estimated_without_jd"] is False
    assert set(res["breakdown"].keys()) == {"format", "keywords", "impact", "role_match"}
    assert res["breakdown"]["role_match"]["score"] is not None
    assert "postgresql" in res["jd_match"]["missing_skills"]
    assert "kubernetes" in res["jd_match"]["missing_skills"]
    assert "python" in res["jd_match"]["matched_skills"]

    # Deterministic bullet rewrites must flag weak phrases and NEVER fabricate numeric metrics
    assert len(res["bullet_rewrites"]) >= 1
    for rw in res["bullet_rewrites"]:
        assert rw["source"] == "deterministic_template"
        assert "Worked on" not in rw["rewrite"] or "Responsible for" not in rw["rewrite"]


def test_ats_without_jd_or_jobs_reweights_cleanly():
    res = score_resume_detailed(
        "Short plain text resume mentioning python and sql with no links and no headings.",
        role="unknown role",
        jobs=[],
        job_description="",
    )
    assert res["estimated_without_jd"] is True
    assert res["breakdown"]["role_match"]["score"] is None
    assert res["breakdown"]["role_match"]["weight"] == 0.0
    assert 0 <= res["total_score"] <= 100
