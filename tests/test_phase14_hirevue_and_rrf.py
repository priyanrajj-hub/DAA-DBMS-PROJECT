"""Phase 14 tests: HireVue-style BARS evidence rubrics, Hybrid RRF RAG abstention guard,
interactive Q&A practice endpoint, and 100+ simultaneous FastAPI HTTP session load test.
"""
from __future__ import annotations

import concurrent.futures
import threading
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
        full_name=f"User {role}",
        company_name="",
        headline="",
        portfolio_url="",
        github_url="",
        email_visible=False,
        ai_consent=False,
        ai_consent_at=None,
        access_token="tok-fake",
    )


def test_rag_hybrid_rrf_abstention_and_citations():
    exps = [
        {
            "id": "e1",
            "company_name": "Amazon",
            "role_title": "SDE Intern",
            "rounds_json": [{"round_name": "Round 1", "round_type": "Coding", "summary": "Binary trees and min-heap"}],
            "topics": ["Trees", "Heaps"],
            "technologies": ["python"],
            "technical_questions": ["Find Kth largest in a stream using a min-heap"],
            "hr_questions": ["Dive Deep example?"],
            "difficulty": "hard",
            "outcome": "selected",
            "prep_tips": "Narrate brute force first and analyze time complexity.",
            "overall_experience": "Probed on edge cases.",
            "is_demo": True,
            "status": "verified",
        }
    ]
    # Relevant query -> returns Hybrid RRF cited answer
    hit = repo_eng.build_rag_prep_answer("Amazon min-heap coding round", exps)
    assert hit["insufficient_data"] is False
    assert hit["retrieval_method"] == "hybrid_rrf_bm25_vector"
    assert "[Source #1]" in hit["answer"]
    assert hit["sources"][0]["company_name"] == "Amazon"

    # Unrelated query -> MUST abstain honestly rather than mixing unrelated companies
    miss = repo_eng.build_rag_prep_answer("quantum submarine cooking recipe", exps)
    assert miss["insufficient_data"] is True
    assert miss["sources"] == []
    assert "no verified placement experiences" in miss["answer"].lower()


def test_hirevue_style_bars_evidence_and_jd_grounded_question():
    cfg = {
        "company_name": "Acme Cloud",
        "role_title": "Backend Engineer",
        "company_profile": "High-throughput distributed SaaS.",
        "job_description": "Design PostgreSQL indexing pipelines and resilient REST APIs tested with pytest.",
        "required_skills": ["postgresql", "rest", "pytest"],
        "knowledge_areas": ["PostgreSQL Indexing"],
    }
    q = ai_eng.generate_next_question(cfg, turn_no=1, difficulty="easy", asked_topics=[])
    assert "Role focus:" in q["question_text"]
    assert "PostgreSQL" in q["question_text"]

    ev = ai_eng.evaluate_answer_rubric(
        "First, I inspect slow PostgreSQL queries using EXPLAIN ANALYZE. "
        "Next, I evaluate the trade-off of B-tree indexing on write latency and cover edge cases with pytest.",
        topic="PostgreSQL Indexing",
        difficulty="easy",
        config=cfg,
    )
    bars = ev["bars_evidence"]
    assert set(bars.keys()) == set(ai_eng.COMPETENCY_KEYS)
    assert bars["technical_depth"]["level"] in (1, 2, 3, 4)
    assert bars["technical_depth"]["evidence_quote"] != ""

    rep = ai_eng.build_session_report(
        session={"current_theta": 0.6, "integrity_score": 95},
        turns=[{"turn_no": 1, "topic": "PostgreSQL Indexing", "difficulty": "easy", "is_followup": False, "answer_text": "x", "score": ev["score"], "theta_after": 0.6, "competency_scores_json": ev["competencies"]}],
        config=cfg,
    )
    assert "bars_summary" in rep
    assert rep["bars_summary"]["problem_solving"]["label"] in {"Developing", "Foundational", "Proficient", "Advanced"}


def test_interactive_practice_eval_endpoint(monkeypatch):
    client = TestClient(app)
    assert client.post("/api/experiences/practice-eval", json={"question": "What is ACID?", "answer_text": "Atomicity..."}).status_code == 401

    student = _fake_user("student")
    orig = auth_mod.get_current_user
    app.dependency_overrides[orig] = lambda: student
    monkeypatch.setattr(repo_route, "enforce_rate_limit", lambda *_a, **_kw: None)
    try:
        res = client.post(
            "/api/experiences/practice-eval",
            json={
                "question": "Explain ACID transactions in SQL.",
                "answer_text": "First, ACID guarantees Atomicity, Consistency, Isolation, and Durability. Trade-off: stricter isolation lowers concurrency, so I test deadlocks and rollback edge cases.",
                "topic": "SQL",
                "company": "Deloitte",
                "role": "Data Analyst",
                "difficulty": "medium",
            },
            headers={"Authorization": "Bearer fake"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["score"] >= 50
        assert "bars_evidence" in body
    finally:
        app.dependency_overrides.pop(orig, None)


def test_http_api_concurrency_105_simultaneous_sessions(monkeypatch):
    """End-to-end FastAPI HTTP load test: 105 simultaneous interview sessions (start -> answer -> event -> analytics)."""
    cfg_id = str(uuid.uuid4())
    lock = threading.Lock()
    db: dict[str, dict] = {
        "configs": {
            cfg_id: {
                "id": cfg_id,
                "company_name": "LoadTest Corp",
                "role_title": "SDE",
                "job_description": "Python, SQL, REST APIs, testing, Docker, algorithms.",
                "required_skills": ["python", "sql", "rest", "docker"],
                "knowledge_areas": ["DSA", "SQL"],
                "duration_minutes": 30,
                "question_count": 2,
                "shortlist_cutoff": 60,
                "status": "active",
            }
        },
        "sessions": {},
        "turns": {},
        "events": {},
    }

    def fake_rest(method, path, *, access_token=None, params=None, json_body=None, prefer=None, use_service_role=False):
        with lock:
            params = params or {}
            if path == "ai_interview_configs" and method == "GET":
                cid = params.get("id", "").replace("eq.", "")
                return [dict(db["configs"][cid])] if cid in db["configs"] else list(db["configs"].values())
            if path == "ai_interview_sessions":
                if method == "POST":
                    sid = str(uuid.uuid4())
                    row = {"id": sid, "tab_switch_count": 0, "blur_count": 0, "paste_count": 0, "fullscreen_exit_count": 0, **json_body}
                    db["sessions"][sid] = row
                    return [dict(row)]
                if method == "GET":
                    if "config_id" in params:
                        cid = params["config_id"].replace("eq.", "")
                        return [dict(s) for s in db["sessions"].values() if s["config_id"] == cid]
                    sid = params.get("id", "").replace("eq.", "")
                    return [dict(db["sessions"][sid])] if sid in db["sessions"] else []
                if method == "PATCH":
                    sid = params.get("id", "").replace("eq.", "")
                    db["sessions"][sid].update(json_body)
                    return [dict(db["sessions"][sid])]
            if path == "ai_interview_turns":
                if method == "POST":
                    tid = str(uuid.uuid4())
                    row = {"id": tid, "answer_text": "", "score": None, "competency_scores_json": {}, **json_body}
                    db["turns"][tid] = row
                    return [dict(row)]
                if method == "GET":
                    sid = params.get("session_id", "").replace("eq.", "")
                    rows = [dict(t) for t in db["turns"].values() if t["session_id"] == sid]
                    rows.sort(key=lambda r: r["turn_no"])
                    return rows
                if method == "PATCH":
                    tid = params.get("id", "").replace("eq.", "")
                    db["turns"][tid].update(json_body)
                    return [dict(db["turns"][tid])]
            if path == "ai_interview_events":
                if method == "POST":
                    eid = len(db["events"]) + 1
                    row = {"id": eid, "created_at": "2026-12-15T11:00:00Z", **json_body}
                    db["events"][eid] = row
                    return [dict(row)]
                if method == "GET":
                    sid = params.get("session_id", "").replace("eq.", "")
                    return [dict(e) for e in db["events"].values() if e["session_id"] == sid]
            return []

    po_user = _fake_user("placement_officer")
    orig_dep = auth_mod.get_current_user
    monkeypatch.setattr(ai_route, "rest_request", fake_rest)
    monkeypatch.setattr(ai_route, "enforce_rate_limit", lambda *_a, **_kw: None)
    monkeypatch.setattr(auth_mod, "get_current_user", lambda *_a, **_kw: po_user)
    app.dependency_overrides[orig_dep] = lambda: po_user

    client = TestClient(app)

    def run_http_session(idx: int) -> float:
        t0 = time.perf_counter()
        hdr = {"Authorization": f"Bearer fake-{idx}"}
        s_res = client.post(
            "/api/ai-interview/sessions/start",
            json={"config_id": cfg_id, "department": ("CSE", "IT", "ECE")[idx % 3], "mode": "mixed", "identity_verified": True, "identity_hash": f"h{idx}"},
            headers=hdr,
        )
        assert s_res.status_code == 200
        sid = s_res.json()["session"]["id"]
        turn = s_res.json()["current_turn"]
        completed = False
        for _ in range(6):
            a_res = client.post(
                f"/api/ai-interview/sessions/{sid}/answer",
                json={
                    "turn_id": turn["id"],
                    "answer_text": (
                        "First, I measure constraints and SQL/REST bottlenecks using EXPLAIN ANALYZE and profiling metrics. "
                        "Next, I design PostgreSQL B-tree indexing with O(log n) lookup, REST caching, and Python service layers. "
                        "Trade-off: extra write overhead and memory, so I validate edge cases, concurrency, and rollback behavior with pytest."
                    ),
                    "transcript_source": "voice",
                },
                headers=hdr,
            )
            assert a_res.status_code == 200
            if a_res.json()["completed"]:
                completed = True
                break
            turn = a_res.json()["next_turn"]
        assert completed is True
        e_res = client.post(f"/api/ai-interview/sessions/{sid}/event", json={"event_type": "tab_switch"}, headers=hdr)
        assert e_res.status_code == 200
        return (time.perf_counter() - t0) * 1000.0

    n = 105
    try:
        t_start = time.perf_counter()
        with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:
            latencies = sorted(pool.map(run_http_session, range(n)))
        total_ms = (time.perf_counter() - t_start) * 1000.0
        p50 = latencies[len(latencies) // 2]
        p95 = latencies[int(0.95 * len(latencies)) - 1]
        analytics = client.get(f"/api/staff/ai-interview/configs/{cfg_id}/analytics", headers={"Authorization": "Bearer po"})
        assert analytics.status_code == 200
        body = analytics.json()
        assert body["total_completed"] == n
        assert len(body["by_department"]) == 3
        print(f"\n[HTTP API CONCURRENCY] {n} simultaneous multi-turn HTTP sessions completed in {total_ms:.1f} ms (p50={p50:.1f} ms, p95={p95:.1f} ms, 0 errors)")
    finally:
        app.dependency_overrides.pop(orig_dep, None)
