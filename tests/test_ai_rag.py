"""Tests for SQLite Vector DB (RAG), Pipeline Intelligence diagnostics, what-if simulator, and AI endpoints."""
from pathlib import Path

from fastapi.testclient import TestClient

from api.main import app
from core.ai.chat_engine import _execute_agent_sql, run_rag_chat
from core.ai.intelligence import compute_pipeline_intelligence
from core.ai.vector_store import (
    ensure_rag_populated,
    hybrid_vector_search,
    local_hash_embedding,
    reindex_rag_store,
)
from db.database import run_all_algorithms_and_persist
from etl.generator import write_raw_dataset
from etl.pipeline import run_etl


def _build_seeded_conn(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    db_path = tmp_path / "ai_test.db"
    write_raw_dataset(raw_dir=raw_dir, n_students=150, seed=42)
    conn, _ = run_etl(db_path=db_path, raw_dir=raw_dir)
    run_all_algorithms_and_persist(conn)
    return conn, db_path


def test_sqlite_vector_db_indexing_and_hybrid_search(tmp_path: Path):
    conn, _ = _build_seeded_conn(tmp_path)
    try:
        vec = local_hash_embedding("python machine learning google")
        assert len(vec) == 256
        norm_sq = sum(x * x for x in vec)
        assert abs(norm_sq - 1.0) < 1e-4

        status = reindex_rag_store(conn, mode="local")
        assert status["total_chunks"] > 40
        assert status["embedding_model"] == "local-hash-256"
        assert status["is_stale"] is False
        assert set(status["namespaces"].keys()) == {
            "student",
            "opening",
            "etl_audit",
            "algorithm_run",
            "knowledge",
        }

        res = hybrid_vector_search(
            conn,
            query="Deloitte CGPA cutoff skills",
            top_k=5,
            namespace="opening",
            prefer_neural=False,
        )
        assert res["index_model"] == "local-hash-256"
        assert len(res["hits"]) == 5
        assert any("Deloitte" in h["title"] for h in res["hits"])

        # Re-check ensure_rag_populated keeps fresh state cleanly
        s2 = ensure_rag_populated(conn, prefer_neural=False)
        assert s2["is_stale"] is False
    finally:
        conn.close()


def test_pipeline_intelligence_diagnostics_and_simulations(tmp_path: Path):
    conn, _ = _build_seeded_conn(tmp_path)
    try:
        intel = compute_pipeline_intelligence(conn, kind="PLACEMENT")
        ov = intel["overview"]
        assert ov["total_students"] == 150
        assert ov["placed_mcmf"] + ov["unplaced_mcmf"] == ov["total_students"]
        assert ov["reroute_gain_vs_greedy"] == ov["placed_mcmf"] - ov["greedy_matched"]
        assert ov["stability_tax_vs_gs"] == ov["placed_mcmf"] - ov["gale_shapley_matched"]
        assert len(intel["what_if_simulations"]) == 4

        for sim in intel["what_if_simulations"]:
            # Relaxation / seat addition cannot reduce MinCostMaxFlow cardinality
            assert sim["simulated_matched"] >= sim["baseline_matched"]
            assert sim["delta_seats"] == sim["simulated_matched"] - sim["baseline_matched"]

        assert len(intel["underfilled_openings"]) > 0
        assert len(intel["top_unplaced_high_cgpa"]) == 10
    finally:
        conn.close()


def test_agent_sql_tool_enforces_strict_readonly_and_offline_fallback(tmp_path: Path, monkeypatch):
    conn, db_path = _build_seeded_conn(tmp_path)
    try:
        good = _execute_agent_sql(
            "SELECT branch, COUNT(*) AS cnt FROM student GROUP BY branch ORDER BY cnt DESC",
            db_path=db_path,
        )
        assert "error" not in good
        assert good["row_count"] == 6

        blocked_delete = _execute_agent_sql("DELETE FROM student", db_path=db_path)
        assert "error" in blocked_delete

        blocked_update = _execute_agent_sql("UPDATE student SET cgpa = 10.0", db_path=db_path)
        assert "error" in blocked_update

        # With external keys cleared, run_rag_chat must still return grounded local fallback cleanly
        monkeypatch.delenv("GEMINI_API_KEY", raising=False)
        monkeypatch.delenv("OPENAI_API_KEY", raising=False)
        res = run_rag_chat(
            conn,
            messages=[{"role": "user", "content": "Summarize unplaced ECE students and Deloitte bottleneck"}],
            kind="PLACEMENT",
            provider="auto",
            top_k=5,
            db_path=db_path,
        )
        assert res["provider_used"] == "local-rag-fallback"
        assert len(res["rag"]["hits"]) == 5
        assert "PLACEMENT" in res["reply"]
    finally:
        conn.close()


def test_ai_endpoints_smoke():
    with TestClient(app) as client:
        intel = client.get("/api/ai/intelligence?kind=PLACEMENT")
        assert intel.status_code == 200
        assert intel.json()["intelligence"]["overview"]["total_students"] == 150

        rag_st = client.get("/api/ai/rag/status")
        assert rag_st.status_code == 200
        assert rag_st.json()["total_chunks"] > 40

        search = client.post(
            "/api/ai/rag/search",
            json={"query": "Ford-Fulkerson augmenting path complexity", "top_k": 4, "prefer_neural": False},
        )
        assert search.status_code == 200
        assert len(search.json()["hits"]) == 4

        bad_chat = client.post(
            "/api/ai/chat",
            json={"messages": [{"role": "user", "content": ""}], "kind": "PLACEMENT"},
        )
        assert bad_chat.status_code == 422
