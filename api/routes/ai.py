"""AI Chatbot, SQLite Vector DB (RAG), and Pipeline Intelligence API routes."""
from fastapi import APIRouter, HTTPException, Query

from api.schemas import (
    AiChatRequest,
    BriefingRequest,
    RagReindexRequest,
    RagSearchRequest,
)
from core.ai.chat_engine import run_rag_chat
from core.ai.intelligence import (
    compute_pipeline_intelligence,
    generate_intelligence_briefing,
)
from core.ai.vector_store import (
    ensure_rag_populated,
    hybrid_vector_search,
    reindex_rag_store,
)
from core.config import DB_PATH
from db.database import get_connection

router = APIRouter(prefix="/api/ai", tags=["ai-intelligence"])


@router.get("/intelligence")
def get_pipeline_intelligence(
    kind: str = Query("PLACEMENT", pattern="^(PLACEMENT|INTERNSHIP|PROJECT)$"),
):
    """Return Pipeline Intelligence diagnostics, bottleneck causes, what-if simulations, and Vector DB status."""
    conn = get_connection()
    try:
        rag_status = ensure_rag_populated(conn, prefer_neural=False)
        intelligence = compute_pipeline_intelligence(conn, kind=kind)
        return {
            "intelligence": intelligence,
            "rag_status": rag_status,
        }
    finally:
        conn.close()


@router.post("/briefing")
def generate_ai_briefing(payload: BriefingRequest):
    """Synthesize an LLM executive briefing grounded in Pipeline Intelligence telemetry."""
    conn = get_connection()
    try:
        return generate_intelligence_briefing(
            conn,
            kind=payload.kind,
            provider=payload.provider,
        )
    finally:
        conn.close()


@router.get("/rag/status")
def rag_status():
    """Return current SQLite Vector DB status, namespace breakdown, and provider availability."""
    conn = get_connection()
    try:
        return ensure_rag_populated(conn, prefer_neural=False)
    finally:
        conn.close()


@router.post("/rag/reindex")
def rag_reindex(payload: RagReindexRequest):
    """Rebuild the SQLite Vector DB index using neural embeddings (Gemini/OpenAI) or local hashing."""
    conn = get_connection()
    try:
        return reindex_rag_store(conn, mode=payload.mode)
    finally:
        conn.close()


@router.post("/rag/search")
def rag_search(payload: RagSearchRequest):
    """Perform hybrid vector + lexical search over the SQLite Vector DB."""
    conn = get_connection()
    try:
        return hybrid_vector_search(
            conn,
            query=payload.query,
            top_k=payload.top_k,
            namespace=payload.namespace,
            prefer_neural=payload.prefer_neural,
        )
    finally:
        conn.close()


@router.post("/chat")
def ai_chat(payload: AiChatRequest):
    """Run grounded RAG + read-only SQL agentic chat with Gemini / OpenAI."""
    conn = get_connection()
    try:
        msgs = [{"role": m.role, "content": m.content} for m in payload.messages]
        return run_rag_chat(
            conn,
            messages=msgs,
            kind=payload.kind,
            provider=payload.provider,
            top_k=payload.top_k,
            namespace=payload.namespace,
            db_path=DB_PATH,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        conn.close()
