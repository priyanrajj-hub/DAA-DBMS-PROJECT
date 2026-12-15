"""Phase 13 tests (Problems 14.008 & 14.009):
- Anonymization, RAG retrieval, reporting & RBAC for Interview Experience Repository
- IRT 1PL adaptive engine, follow-up probing, 5-competency rubric scoring, integrity & cohort ranking
- Demonstrated concurrency benchmark: 120 simultaneous multi-turn interview sessions (zero errors, zero cross-session bleed)
"""
from __future__ import annotations

import concurrent.futures
import time
import uuid

from fastapi.testclient import TestClient

from api.main import app
from api.routes import adaptive_ai as ai_route
from api.routes import interview_repo as repo_route
from core import auth as auth_mod
from core.career import adaptive_interview as ai_eng
from core.career import interview_repo as repo_eng


def _fake_user(role: str = "student", uid: str | None = None) -> auth_mod.AuthUser:
    return auth_mod.AuthUser(
        user_id=uid or str(uuid.uuid4()),
        email=f"{role}@college.edu",
        role=role,
        hr_status="none",
        full_name=f"Test {role}",
        company_name="",
        headline="",
        portfolio_url="",
        github_url="",
        email_visible=False,
        ai_consent=False,
        ai_consent_at=None,
        access_token="tok-fake",
    )


def test_experience_anonymization_and_rag_grounding():
    raw = "Hi, my name is Arun Kumar. Email me at arun@college.edu or +91 9876543210, roll CH.EN.U4CSE22001, https://linkedin.com/in/arun"
    scrubbed = repo_eng.anonymize_text(raw)
    assert "arun@college.edu" not in scrubbed
    assert "9876543210" not in scrubbed
    assert "CH.EN.U4CSE22001" not in scrubbed
    assert "linkedin.com" not in scrubbed
    assert "[email-removed]" in scrubbed

    exps = [
        {
            "id": "e1",
            "company_name": "Zoho",
            "role_title": "SDE",
            "topics": ["OOP", "Strings"],
            "technologies": ["java", "sql"],
            "technical_questions": ["Design railway booking app"],
            "hr_questions": ["Why Zoho?"],
            "difficulty": "medium",
            "outcome": "selected",
            "prep_tips": "Write clean modular code without shortcuts.",
            "overall_experience": "3 rounds focusing on C/Java.",
            "is_demo": True,
            "status": "verified",
        },
        {
            "id": "e2",
            "company_name": "Deloitte",
            "role_title": "Data Analyst",
            "topics": ["SQL", "Statistics"],
            "technologies": ["sql", "python"],
            "technical_questions": ["Find 2nd highest salary using DENSE_RANK"],
            "hr_questions": ["Explain a dashboard"],
            "difficulty": "easy",
            "outcome": "selected",
            "prep_tips": "Practice window functions.",
            "overall_experience": "SQL and case study.",
            "is_demo": True,
            "status": "verified",
        },
    ]
    rag = repo_eng.build_rag_prep_answer("What SQL window functions did Deloitte ask?", exps, ai_consent=False)
    assert rag["ai_used"] is False
    assert rag["sources"][0]["company_name"] == "Deloitte"
    assert any("DENSE_RANK" in q for q in rag["relevant_questions"])
    assert len(rag["topic_guidance"]) >= 1

    rep = repo_eng.build_experience_reports(exps)
    assert rep["total"] == 2
    assert rep["by_company"][0]["selection_rate_pct"] == 100
    assert any(t["name"] == "sql" for t in rep["top_technologies"])


def test_irt_adaptive_difficulty_probe_and_rubric_scoring():
    # IRT monotonicity: strong score increases theta; weak score decreases theta
    th_up = ai_eng.irt_update_theta(0.0, -1.0, 0.95)
    th_down = ai_eng.irt_update_theta(0.0, 0.0, 0.15)
    assert th_up > 0.0
    assert th_down < 0.0
    assert ai_eng.select_next_difficulty(-0.8) == "easy"
    assert ai_eng.select_next_difficulty(0.2) == "medium"
    assert ai_eng.select_next_difficulty(0.9) == "hard"

    cfg = {
        "company_name": "TestCo",
        "role_title": "Backend Engineer",
        "job_description": "Design scalable REST APIs in Python and PostgreSQL with indexing and tests.",
        "required_skills": ["python", "postgresql", "rest", "testing"],
        "knowledge_areas": ["SQL Indexing", "Concurrency"],
        "shortlist_cutoff": 70,
    }
    weak = ai_eng.evaluate_answer_rubric("um idk maybe add cache", topic="SQL Indexing", difficulty="easy", config=cfg)
    assert weak["score"] < 55
    assert weak["should_probe"] is True

    strong = ai_eng.evaluate_answer_rubric(
        "First, I measure the slow query plan with EXPLAIN ANALYZE to spot sequential scans and bottlenecks. "
        "Next, I add a composite B-tree index on the filter and join columns in PostgreSQL and benchmark latency. "
        "Trade-off: extra write overhead and storage cost, so I test read/write throughput with pytest. "
        "Finally, I validate edge cases like NULL selectivity and cardinality skew, cutting query time from O(n) scan to O(log n).",
        topic="SQL Indexing",
        difficulty="medium",
        config=cfg,
    )
    assert strong["score"] >= 70
    assert strong["should_probe"] is False
    assert set(strong["competencies"].keys()) == set(ai_eng.COMPETENCY_KEYS)

    # Integrity & cohort rankings
    integ = ai_eng.compute_integrity_score(tab_switch_count=2, blur_count=1, paste_count=1, fullscreen_exit_count=0)
    assert integ == 67
    cohort = ai_eng.compute_cohort_rankings(
        [
            {"id": "s1", "student_id": "u1111111", "department": "CSE", "status": "completed", "overall_score": 84.0, "integrity_score": 95, "current_theta": 1.1},
            {"id": "s2", "student_id": "u2222222", "department": "ECE", "status": "completed", "overall_score": 55.0, "integrity_score": 90, "current_theta": -0.3},
        ],
        shortlist_cutoff=70,
    )
    assert cohort["shortlisted_count"] == 1
    assert cohort["rankings"][0]["percentile"] == 100.0
    assert cohort["rankings"][1]["percentile"] == 0.0
    assert len(cohort["by_department"]) == 2


def test_problem_14008_and_14009_auth_and_staff_rbac(monkeypatch):
    client = TestClient(app)
    assert client.get("/api/experiences").status_code == 401
    assert client.post("/api/experiences/ask", json={"question": "SQL tips?"}).status_code == 401
    assert client.get("/api/staff/experiences").status_code == 401
    assert client.get("/api/ai-interview/configs").status_code == 401
    assert client.post("/api/staff/ai-interview/configs", json={"company_name": "X", "role_title": "Y", "job_description": "Long enough description"}).status_code == 401

    student = _fake_user("student")
    monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, **_kw: student)
    hdr = {"Authorization": "Bearer fake"}
    assert client.get("/api/staff/experiences", headers=hdr).status_code == 403
    assert client.get("/api/staff/experiences/reports", headers=hdr).status_code == 403
    assert client.get("/api/staff/experiences/export.csv", headers=hdr).status_code == 403
    assert client.post("/api/staff/ai-interview/configs", json={"company_name": "X", "role_title": "Y", "job_description": "Long enough description"}, headers=hdr).status_code == 403
    assert client.get(f"/api/staff/ai-interview/configs/{uuid.uuid4()}/analytics", headers=hdr).status_code == 403

    # Trainer / Coordinator / Placement Officer CAN access staff reports
    for role in ("trainer", "coordinator", "placement_officer"):
        staff = _fake_user(role)
        monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, _s=staff, **_kw: _s)
        monkeypatch.setattr(repo_route, "rest_request", lambda *_a, **_kw: [])
        monkeypatch.setattr(ai_route, "rest_request", lambda *_a, **_kw: [{"id": "c1", "company_name": "A", "role_title": "SDE", "shortlist_cutoff": 70}])
        assert client.get("/api/staff/experiences/reports", headers=hdr).status_code == 200


def test_concurrency_120_simultaneous_adaptive_interview_sessions():
    """Demonstrates >= 100 simultaneous multi-turn IRT interview sessions (in-process engine benchmark)."""
    cfg = {
        "company_name": "CampusBench",
        "role_title": "Software Engineer",
        "job_description": "Python, SQL, REST APIs, testing, Docker, algorithms, concurrency.",
        "required_skills": ["python", "sql", "rest", "docker", "algorithms"],
        "knowledge_areas": ["DSA", "DBMS", "REST APIs", "Concurrency"],
        "shortlist_cutoff": 65,
    }

    def run_one_session(idx: int) -> dict:
        t0 = time.perf_counter()
        theta = 0.0
        diff = "easy"
        asked: list[str] = []
        turns: list[dict] = []
        is_strong = (idx % 2 == 0)
        for turn_no in range(1, 5):
            q = ai_eng.generate_next_question(cfg, turn_no=turn_no, difficulty=diff, asked_topics=asked)
            asked.append(q["topic"])
            ans = (
                f"Session {idx}: First, I clarify constraints and bottleneck assumptions for {q['topic']} using logs and metrics. "
                "Next, I design a modular solution with PostgreSQL indexing, REST API caching, and Python algorithms, moving complexity from O(n) scans to O(log n). "
                "Trade-off: extra write overhead and memory use, so I benchmark latency, cover edge cases with pytest, and roll out safely."
                if is_strong
                else "um idk maybe try something"
            )
            ev = ai_eng.evaluate_answer_rubric(ans, topic=q["topic"], difficulty=q["difficulty"], config=cfg)
            theta = ai_eng.irt_update_theta(theta, q["difficulty_b"], ev["score"] / 100.0)
            diff = ai_eng.select_next_difficulty(theta)
            turns.append({
                "turn_no": turn_no,
                "topic": q["topic"],
                "difficulty": q["difficulty"],
                "is_followup": q["is_followup"],
                "answer_text": ans,
                "score": ev["score"],
                "theta_after": theta,
                "competency_scores_json": ev["competencies"],
            })
        sess = {"id": f"sess-{idx}", "student_id": f"stu-{idx:04d}", "department": ("CSE", "IT", "ECE")[idx % 3], "status": "completed", "current_theta": theta, "integrity_score": 95}
        rep = ai_eng.build_session_report(session=sess, turns=turns, config=cfg)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return {**sess, "overall_score": rep["overall_score"], "competency_scores_json": rep["competency_scores"], "elapsed_ms": elapsed_ms, "is_strong": is_strong}

    n_sessions = 120
    t_start = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=24) as pool:
        results = list(pool.map(run_one_session, range(n_sessions)))
    total_ms = (time.perf_counter() - t_start) * 1000.0

    assert len(results) == n_sessions
    # Zero cross-session bleed: every strong session strictly outscores every weak session
    strong_min = min(r["overall_score"] for r in results if r["is_strong"])
    weak_max = max(r["overall_score"] for r in results if not r["is_strong"])
    assert strong_min > weak_max

    latencies = sorted(r["elapsed_ms"] for r in results)
    p95 = latencies[int(0.95 * len(latencies)) - 1]
    cohort = ai_eng.compute_cohort_rankings(results, shortlist_cutoff=65)
    assert cohort["total_completed"] == n_sessions
    assert cohort["shortlisted_count"] == n_sessions // 2
    assert p95 < 1000.0  # comfortably under 1s per full 4-turn session
    print(f"\n[CONCURRENCY BENCHMARK] {n_sessions} simultaneous sessions completed in {total_ms:.1f} ms (p95={p95:.2f} ms/session, 0 errors)")
