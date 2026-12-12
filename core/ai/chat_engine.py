"""Agentic RAG Chatbot with SQLite Vector DB retrieval and Read-Only SQL tool calling."""
from __future__ import annotations

import json
import os
import re
import sqlite3
import time
from pathlib import Path
from typing import Any

import httpx

from core.ai.intelligence import compute_pipeline_intelligence
from core.ai.vector_store import hybrid_vector_search
from core.config import (
    DB_PATH,
    GEMINI_CHAT_MODEL,
    GEMINI_PRO_MODEL,
    OPENAI_CHAT_MODEL,
)
from db.database import get_connection

_FORBIDDEN_SQL_RE = re.compile(
    r"\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|VACUUM|REINDEX|PRAGMA)\b",
    re.IGNORECASE,
)

_SCHEMA_GUIDE = (
    "Tables: student(student_id, roll_no, name, branch, cgpa, cgpa_imputed, backlogs, resume_text), "
    "skill(skill_id, skill_name), student_skill(student_id, skill_id), "
    "opening(opening_id, org_name, kind, title, domain, package_display, location, capacity, min_cgpa, max_backlogs), "
    "opening_skill(opening_id, skill_id), opening_branch(opening_id, branch), "
    "preference(student_id, opening_id, rank), algo_run(run_id, algorithm, kind, matched, avg_rank, top_choice, blocking_pairs, runtime_ms, augmentations), "
    "allocation(run_id, student_id, opening_id, is_manual_override), "
    "data_quality_log(log_id, source, issue, detail, raw_value, cleaned_value), rag_chunks.\n"
    "Views: v_candidate_edges(student_id, opening_id, kind, pref_rank, cgpa, skills_matched, skills_required, score), "
    "v_allocation_detail(run_id, algorithm, kind, student_id, opening_id, pref_rank, is_manual_override), "
    "v_final_allocation, v_opening_fill_rate, v_unplaced_students, v_branch_placement, v_algo_comparison."
)


def _resolve_db_path(conn: sqlite3.Connection, fallback: Path) -> Path:
    try:
        for row in conn.execute("PRAGMA database_list").fetchall():
            if row["name"] == "main" and row["file"]:
                return Path(row["file"])
    except Exception:
        pass
    return fallback


def _execute_agent_sql(sql: str, db_path: Path = DB_PATH) -> dict[str, Any]:
    """Execute a read-only SELECT / WITH query safely via SQLite's strict authorizer."""
    cleaned = re.sub(r"--.*$", "", sql, flags=re.MULTILINE).strip().rstrip(";").strip()
    if not cleaned or ";" in cleaned:
        return {"error": "Only a single SELECT or WITH statement is permitted."}
    head = cleaned.lstrip("(").upper()
    if not (head.startswith("SELECT") or head.startswith("WITH")):
        return {"error": "Only read-only SELECT or WITH queries are allowed."}
    if _FORBIDDEN_SQL_RE.search(cleaned):
        return {"error": "Mutation or DDL keywords are forbidden."}

    ro_conn = get_connection(db_path=db_path, read_only=True)
    try:
        t0 = time.perf_counter()
        cur = ro_conn.execute(cleaned)
        cols = [d[0] for d in (cur.description or [])]
        raw_rows = cur.fetchmany(31)
        truncated = len(raw_rows) > 30
        rows = [dict(zip(cols, r)) for r in raw_rows[:30]]
        return {
            "sql": cleaned,
            "columns": cols,
            "row_count": len(rows),
            "truncated": truncated,
            "runtime_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            "rows": rows,
        }
    except Exception as exc:
        return {"sql": cleaned, "error": str(exc)}
    finally:
        ro_conn.close()


def _format_rag_context(hits: list[dict[str, Any]]) -> str:
    if not hits:
        return "No matching RAG chunks found."
    lines = []
    for idx, h in enumerate(hits, start=1):
        lines.append(
            f"[{idx}] ({h['namespace']} | {h['ref_id']} | sim={h['score']:.3f}) {h['title']}: {h['content']}"
        )
    return "\n".join(lines)


def _system_instruction(kind: str, rag_context: str, diag: dict[str, Any]) -> str:
    ov = diag["overview"]
    compact_diag = {
        "kind": kind,
        "overview": ov,
        "root_causes": diag["root_cause_breakdown"],
        "top_underfilled": [
            {
                "org": u["org_name"],
                "filled": u["filled"],
                "capacity": u["capacity"],
                "min_cgpa": u["min_cgpa"],
                "dominant_blocker": u["dominant_bottleneck"],
            }
            for u in diag["underfilled_openings"][:6]
        ],
        "what_if": [
            {"label": s["label"], "delta_seats": s["delta_seats"], "new_matched": s["simulated_matched"]}
            for s in diag["what_if_simulations"]
        ],
    }
    return (
        "You are AllocIQ Assistant, an engineering-grade placement allocation, DBMS, and DAA algorithms advisor.\n"
        "Strict accuracy rules:\n"
        "- Base EVERY claim on the Retrieved Vector DB Context, Pipeline Intelligence Snapshot, or live results from `run_readonly_sql`.\n"
        "- When a question asks for exact student lists, rankings, counts, SQL debugging, or opening comparisons, call `run_readonly_sql` first instead of guessing.\n"
        "- Keep answers concise, factual, structured, and cite exact roll numbers, company names, metrics, and retrieved sources.\n"
        "- Do not invent numbers or claim facts not seen in context or SQL output.\n\n"
        f"Active Category: {kind}\n"
        f"SQLite Schema:\n{_SCHEMA_GUIDE}\n\n"
        f"Live Pipeline Intelligence Snapshot:\n{json.dumps(compact_diag, ensure_ascii=False)}\n\n"
        f"Retrieved Vector DB Chunks (Top-K RAG Hits):\n{rag_context}"
    )


def _chat_via_gemini(
    messages: list[dict[str, str]],
    sys_prompt: str,
    api_key: str,
    model_name: str,
    db_path: Path,
) -> tuple[str, str, list[dict[str, Any]]]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
    tools = [
        {
            "functionDeclarations": [
                {
                    "name": "run_readonly_sql",
                    "description": (
                        "Execute a read-only SQLite SELECT or WITH query against the normalized AllocIQ database "
                        "(student, opening, preference, v_candidate_edges, v_allocation_detail, v_opening_fill_rate, data_quality_log)."
                    ),
                    "parameters": {
                        "type": "OBJECT",
                        "properties": {
                            "sql": {"type": "STRING", "description": "Valid SQLite SELECT or WITH query"}
                        },
                        "required": ["sql"],
                    },
                }
            ]
        }
    ]

    contents: list[dict[str, Any]] = []
    for m in messages[-10:]:
        role = "model" if m["role"] == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": m["content"]}]})

    sql_traces: list[dict[str, Any]] = []
    with httpx.Client(timeout=25.0) as client:
        for _ in range(4):
            payload = {
                "systemInstruction": {"parts": [{"text": sys_prompt}]},
                "contents": contents,
                "tools": tools,
                "generationConfig": {"temperature": 0.2, "maxOutputTokens": 900},
            }
            resp = client.post(url, params={"key": api_key}, json=payload)
            if resp.status_code != 200:
                raise RuntimeError(f"Gemini HTTP {resp.status_code}: {resp.text[:260]}")

            data = resp.json()
            candidates = data.get("candidates") or []
            if not candidates:
                raise RuntimeError("Gemini returned empty candidates")

            cand_content = candidates[0].get("content", {})
            parts = cand_content.get("parts") or []
            fn_calls = [p["functionCall"] for p in parts if "functionCall" in p]
            if not fn_calls:
                text = "".join(p.get("text", "") for p in parts if "text" in p).strip()
                if not text:
                    raise RuntimeError("Gemini returned empty text response")
                return text, model_name, sql_traces

            # Preserve full model turn (including any thoughtSignature) as required by Gemini API
            contents.append(cand_content)
            response_parts: list[dict[str, Any]] = []
            for fc in fn_calls:
                name = fc.get("name", "")
                args = fc.get("args") or {}
                if name == "run_readonly_sql":
                    res = _execute_agent_sql(str(args.get("sql", "")), db_path=db_path)
                    sql_traces.append(res)
                else:
                    res = {"error": f"Unknown tool: {name}"}
                response_parts.append({
                    "functionResponse": {
                        "name": name,
                        "response": {"result": res},
                    }
                })
            contents.append({"role": "user", "parts": response_parts})

    raise RuntimeError("Gemini tool loop exceeded maximum turns")


def _chat_via_openai(
    messages: list[dict[str, str]],
    sys_prompt: str,
    api_key: str,
    model_name: str,
    db_path: Path,
) -> tuple[str, str, list[dict[str, Any]]]:
    tools = [
        {
            "type": "function",
            "function": {
                "name": "run_readonly_sql",
                "description": "Execute a read-only SQLite SELECT or WITH query against AllocIQ DB.",
                "parameters": {
                    "type": "object",
                    "properties": {"sql": {"type": "string"}},
                    "required": ["sql"],
                },
            },
        }
    ]
    oai_msgs: list[dict[str, Any]] = [{"role": "system", "content": sys_prompt}]
    for m in messages[-10:]:
        oai_msgs.append({"role": "assistant" if m["role"] == "assistant" else "user", "content": m["content"]})

    sql_traces: list[dict[str, Any]] = []
    with httpx.Client(timeout=25.0) as client:
        for _ in range(4):
            resp = client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "model": model_name,
                    "messages": oai_msgs,
                    "tools": tools,
                    "temperature": 0.2,
                    "max_tokens": 900,
                },
            )
            if resp.status_code != 200:
                raise RuntimeError(f"OpenAI HTTP {resp.status_code}: {resp.text[:260]}")

            msg = resp.json()["choices"][0]["message"]
            tool_calls = msg.get("tool_calls") or []
            if not tool_calls:
                return (msg.get("content") or "").strip(), model_name, sql_traces

            oai_msgs.append(msg)
            for tc in tool_calls:
                fn = tc["function"]
                if fn["name"] == "run_readonly_sql":
                    args = json.loads(fn.get("arguments") or "{}")
                    res = _execute_agent_sql(str(args.get("sql", "")), db_path=db_path)
                    sql_traces.append(res)
                else:
                    res = {"error": f"Unknown tool: {fn['name']}"}
                oai_msgs.append({
                    "role": "tool",
                    "tool_call_id": tc["id"],
                    "content": json.dumps(res, ensure_ascii=False),
                })

    raise RuntimeError("OpenAI tool loop exceeded maximum turns")


def _fallback_rag_reply(
    query: str,
    kind: str,
    hits: list[dict[str, Any]],
    diag: dict[str, Any],
    provider_note: str | None,
) -> str:
    ov = diag["overview"]
    top_hits = "\n".join(f"- {h['title']}: {h['content']}" for h in hits[:4])
    best_sim = diag["what_if_simulations"][0] if diag["what_if_simulations"] else None
    sim_line = (
        f"Top policy simulation ({best_sim['label']}): +{best_sim['delta_seats']} seats ({best_sim['baseline_matched']} -> {best_sim['simulated_matched']})."
        if best_sim
        else ""
    )
    prefix = f"[Local RAG + SQL Fallback — {provider_note}]\n" if provider_note else ""
    return (
        f"{prefix}Category {kind}: {ov['placed_mcmf']}/{ov['total_students']} students placed "
        f"({ov['kind_openings']} openings, {ov['kind_seats']} total seats, {ov['vacant_seats']} vacant seats).\n"
        f"{sim_line}\n\nMost relevant records retrieved from SQLite Vector DB:\n{top_hits}"
    ).strip()


def run_rag_chat(
    conn: sqlite3.Connection,
    messages: list[dict[str, str]],
    kind: str = "PLACEMENT",
    provider: str = "auto",
    top_k: int = 8,
    namespace: str | None = None,
    db_path: Path = DB_PATH,
) -> dict[str, Any]:
    """Execute end-to-end RAG retrieval + live Pipeline Intelligence + Gemini/OpenAI SQL-grounded chat."""
    t0 = time.perf_counter()
    user_query = next((m["content"] for m in reversed(messages) if m["role"] == "user"), "").strip()
    if not user_query:
        raise ValueError("At least one non-empty user message is required.")

    rag_res = hybrid_vector_search(
        conn,
        query=user_query,
        top_k=top_k,
        namespace=namespace or None,
        prefer_neural=True,
    )
    resolved_db_path = _resolve_db_path(conn, db_path)
    hits = rag_res["hits"]
    diag = compute_pipeline_intelligence(conn, kind=kind)
    sys_prompt = _system_instruction(kind, _format_rag_context(hits), diag)

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()

    reply: str | None = None
    provider_used = "local-rag-fallback"
    model_used = rag_res["index_model"]
    sql_traces: list[dict[str, Any]] = []
    errors: list[str] = []

    if provider in ("auto", "gemini") and gemini_key:
        for gm in (GEMINI_CHAT_MODEL, GEMINI_PRO_MODEL):
            try:
                reply, model_used, sql_traces = _chat_via_gemini(
                    messages=messages,
                    sys_prompt=sys_prompt,
                    api_key=gemini_key,
                    model_name=gm,
                    db_path=resolved_db_path,
                )
                provider_used = "gemini"
                break
            except Exception as exc:
                errors.append(f"gemini({gm}): {exc}")

    if reply is None and provider in ("auto", "openai") and openai_key:
        try:
            reply, model_used, sql_traces = _chat_via_openai(
                messages=messages,
                sys_prompt=sys_prompt,
                api_key=openai_key,
                model_name=OPENAI_CHAT_MODEL,
                db_path=resolved_db_path,
            )
            provider_used = "openai"
        except Exception as exc:
            errors.append(f"openai({OPENAI_CHAT_MODEL}): {exc}")

    fallback_reason = " | ".join(errors) if (reply is None and errors) else None
    if reply is None:
        reply = _fallback_rag_reply(user_query, kind, hits, diag, fallback_reason)

    return {
        "reply": reply,
        "provider_used": provider_used,
        "model_used": model_used,
        "fallback_reason": fallback_reason,
        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        "rag": {
            "index_model": rag_res["index_model"],
            "query_model": rag_res["query_model"],
            "total_searched": rag_res["total_searched"],
            "retrieval_ms": rag_res["retrieval_ms"],
            "hits": hits,
        },
        "sql_traces": sql_traces,
    }
