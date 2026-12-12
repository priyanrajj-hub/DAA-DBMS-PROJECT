"""SQLite-backed Vector Database (RAG) supporting neural embeddings (Gemini / OpenAI) and local fallback."""
from __future__ import annotations

import json
import math
import os
import re
import sqlite3
import struct
import time
import zlib
from typing import Any

import httpx

from core.config import (
    GEMINI_EMBED_MODEL,
    OPENAI_EMBED_MODEL,
    RAG_EMBED_DIM,
)

_TOKEN_RE = re.compile(r"[a-z0-9_+#.-]+", re.IGNORECASE)
_EMBED_COOLDOWN_UNTIL: dict[str, float] = {}


def ensure_rag_schema(conn: sqlite3.Connection) -> None:
    """Create rag_chunks vector table and index if migrating an older SQLite DB file."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS rag_chunks (
            chunk_id        INTEGER PRIMARY KEY AUTOINCREMENT,
            namespace       TEXT    NOT NULL CHECK (namespace IN ('student', 'opening', 'etl_audit', 'algorithm_run', 'knowledge')),
            ref_id          TEXT    NOT NULL,
            title           TEXT    NOT NULL,
            content         TEXT    NOT NULL,
            metadata_json   TEXT    NOT NULL DEFAULT '{}',
            embedding_model TEXT    NOT NULL,
            embedding_dim   INTEGER NOT NULL CHECK (embedding_dim > 0),
            embedding_blob  BLOB    NOT NULL,
            updated_at      TEXT    NOT NULL DEFAULT (datetime('now')),
            UNIQUE (namespace, ref_id)
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_rag_namespace ON rag_chunks(namespace)")
    conn.commit()


def _l2_normalize(vec: list[float]) -> list[float]:
    norm = math.sqrt(sum(v * v for v in vec))
    if norm <= 1e-12:
        return vec
    return [v / norm for v in vec]


def _pack_vector(vec: list[float]) -> bytes:
    normed = _l2_normalize(vec)
    return struct.pack(f"<{len(normed)}f", *normed)


def _unpack_vector(blob: bytes, dim: int) -> tuple[float, ...]:
    return struct.unpack(f"<{dim}f", blob)


def local_hash_embedding(text: str, dim: int = RAG_EMBED_DIM) -> list[float]:
    """Deterministic L2-normalized feature-hashing embedding (unigrams + bigrams + char 3-grams)."""
    vec = [0.0] * dim
    tokens = _TOKEN_RE.findall(text.lower())
    if not tokens:
        vec[0] = 1.0
        return vec

    for i, tok in enumerate(tokens):
        h = zlib.crc32(tok.encode("utf-8"))
        idx = h % dim
        sign = 1.0 if ((h >> 8) & 1) == 0 else -1.0
        vec[idx] += sign * (1.3 if len(tok) > 3 else 0.9)

        if i + 1 < len(tokens):
            bg = f"{tok}_{tokens[i + 1]}"
            hb = zlib.crc32(bg.encode("utf-8"))
            vec[hb % dim] += (1.0 if ((hb >> 9) & 1) == 0 else -1.0) * 0.75

        if len(tok) >= 4:
            for j in range(len(tok) - 2):
                tri = tok[j : j + 3]
                ht = zlib.crc32(tri.encode("utf-8"))
                vec[ht % dim] += (1.0 if ((ht >> 7) & 1) == 0 else -1.0) * 0.25

    return _l2_normalize(vec)


def _embed_gemini_batch(
    texts: list[str],
    api_key: str,
    task_type: str = "RETRIEVAL_DOCUMENT",
    dim: int = RAG_EMBED_DIM,
) -> list[list[float]]:
    """Embed texts using Gemini AI Studio batchEmbedContents in batches of 100."""
    out: list[list[float]] = []
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_EMBED_MODEL}:batchEmbedContents"
    with httpx.Client(timeout=25.0) as client:
        for i in range(0, len(texts), 50):
            batch = texts[i : i + 50]
            reqs = [
                {
                    "model": f"models/{GEMINI_EMBED_MODEL}",
                    "content": {"parts": [{"text": t[:900]}]},
                    "taskType": task_type,
                    "outputDimensionality": dim,
                }
                for t in batch
            ]
            resp = client.post(url, params={"key": api_key}, json={"requests": reqs})
            if resp.status_code != 200:
                raise RuntimeError(f"Gemini batchEmbedContents HTTP {resp.status_code}: {resp.text[:240]}")
            data = resp.json()
            for item in data.get("embeddings", []):
                out.append(_l2_normalize([float(x) for x in item["values"]]))
    if len(out) != len(texts):
        raise RuntimeError(f"Gemini embedding count mismatch: expected {len(texts)}, got {len(out)}")
    return out


def _embed_gemini_query(text: str, api_key: str, dim: int = RAG_EMBED_DIM) -> list[float]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_EMBED_MODEL}:embedContent"
    with httpx.Client(timeout=12.0) as client:
        resp = client.post(
            url,
            params={"key": api_key},
            json={
                "model": f"models/{GEMINI_EMBED_MODEL}",
                "content": {"parts": [{"text": text[:4000]}]},
                "taskType": "RETRIEVAL_QUERY",
                "outputDimensionality": dim,
            },
        )
    if resp.status_code != 200:
        raise RuntimeError(f"Gemini embedContent HTTP {resp.status_code}: {resp.text[:240]}")
    vals = resp.json()["embedding"]["values"]
    return _l2_normalize([float(x) for x in vals])


def _embed_openai_batch(
    texts: list[str],
    api_key: str,
    dim: int = RAG_EMBED_DIM,
) -> list[list[float]]:
    out: list[list[float]] = []
    with httpx.Client(timeout=25.0) as client:
        for i in range(0, len(texts), 128):
            batch = [t[:6000] for t in texts[i : i + 128]]
            resp = client.post(
                "https://api.openai.com/v1/embeddings",
                headers={"Authorization": f"Bearer {api_key}"},
                json={"model": OPENAI_EMBED_MODEL, "input": batch, "dimensions": dim},
            )
            if resp.status_code != 200:
                raise RuntimeError(f"OpenAI embeddings HTTP {resp.status_code}: {resp.text[:240]}")
            items = sorted(resp.json()["data"], key=lambda x: x["index"])
            for item in items:
                out.append(_l2_normalize([float(x) for x in item["embedding"]]))
    return out


def _corpus_fingerprint(conn: sqlite3.Connection) -> str:
    s_cnt = conn.execute("SELECT COUNT(*) FROM student").fetchone()[0]
    o_cnt = conn.execute("SELECT COUNT(*) FROM opening").fetchone()[0]
    dql_cnt = conn.execute("SELECT COUNT(*) FROM data_quality_log").fetchone()[0]
    max_run = conn.execute("SELECT COALESCE(MAX(run_id), 0) FROM algo_run").fetchone()[0]
    ovr_cnt = conn.execute("SELECT COUNT(*) FROM allocation WHERE is_manual_override = 1").fetchone()[0]
    return f"s={s_cnt}|o={o_cnt}|q={dql_cnt}|r={max_run}|ov={ovr_cnt}"


def build_rag_documents(conn: sqlite3.Connection) -> list[dict[str, Any]]:
    """Compile rich searchable documents across students, openings, ETL logs, runs, and DAA/DBMS docs."""
    docs: list[dict[str, Any]] = []

    # 1. Domain & Architecture Knowledge documents
    knowledge_cards = [
        (
            "kb_daa_flow",
            "DAA Flow Network Formulation & Complexity",
            (
                "AllocIQ models two-sided placement allocation as a single directed residual flow network: "
                "Source ->(cap=1) Student ->(cap=1) Opening ->(cap=opening.capacity) Sink. "
                "Six solvers are compared: Greedy O(S log S + E), Ford-Fulkerson DFS O(E * F), "
                "Edmonds-Karp BFS O(V * E^2), Dinic level-graph + blocking flow O(E * sqrt(V)) on unit bipartite graphs, "
                "Min-Cost Max-Flow SPFA O(F * V * E) with edge cost 10*student_rank + (100 - company_score)//4 "
                "(maximizes seats first, then minimizes rank & honors company match score), and "
                "student-proposing Gale-Shapley O(E) achieving 0 blocking pairs."
            ),
            {"topic": "algorithms", "category": "DAA"},
        ),
        (
            "kb_dbms_schema",
            "DBMS 3NF Schema, Triggers, Views & SQL Console",
            (
                "AllocIQ SQLite schema is normalized to 3NF across core tables: student, skill, student_skill, "
                "opening, opening_skill, opening_branch, preference, algo_run, allocation, data_quality_log, and rag_chunks. "
                "SQLite BEFORE INSERT and BEFORE UPDATE triggers (trg_capacity, trg_capacity_update) abort any "
                "allocation that exceeds an opening's seat capacity with SQLite IntegrityError (HTTP 409 on Manual Override). "
                "Views include v_candidate_edges (eligible + preferred edges scoring 50*skill_coverage + 5*cgpa), "
                "v_allocation_detail, v_final_allocation, v_opening_fill_rate, v_unplaced_students, v_branch_placement, v_algo_comparison."
            ),
            {"topic": "database", "category": "DBMS"},
        ),
        (
            "kb_etl_pipeline",
            "Unstructured Data ETL & Quality Log Pipeline",
            (
                "The ETL pipeline repairs messy CSV/JSON inputs: word-boundary regex skill extraction so 'javascript' "
                "never false-matches 'java', fuzzy company/preference matching via difflib (cutoff 0.75), branch alias normalization "
                "(CSE, CCE, ECE, EEE, IT, MECH), percentage-to-CGPA scaling, comma-decimal repair, per-branch median CGPA imputation, "
                "and duplicate roll-number consolidation keeping the richest resume/CGPA/preference record. Every fix is logged in data_quality_log."
            ),
            {"topic": "etl", "category": "Pipeline"},
        ),
        (
            "kb_greedy_vs_stability",
            "Why Greedy Fails and Max-Flow vs Gale-Shapley Trade-off",
            (
                "Greedy allocates students in descending CGPA order without backtracking. Early high-CGPA choices fill openings "
                "that were a lower-CGPA student's only valid option, reducing total placements. Ford-Fulkerson, Edmonds-Karp, Dinic, "
                "and Min-Cost Max-Flow resolve this via backward residual edges that reroute existing matches to unlock blocked seats. "
                "However, pure maximum-cardinality flow can leave blocking pairs (envy where a student and company prefer each other over current matches), "
                "whereas Gale-Shapley eliminates all blocking pairs (0 blocking pairs) at the expense of slightly fewer seats filled."
            ),
            {"topic": "tradeoff", "category": "DAA"},
        ),
    ]
    for ref_id, title, content, meta in knowledge_cards:
        docs.append({
            "namespace": "knowledge",
            "ref_id": ref_id,
            "title": title,
            "content": f"{title}. {content}",
            "metadata": meta,
        })

    # 2. Algorithm Run documents (latest run per kind/algorithm)
    run_rows = conn.execute("SELECT * FROM v_algo_comparison ORDER BY kind, matched DESC").fetchall()
    for r in run_rows:
        aug_txt = f"{r['augmentations']} augmentations" if r["augmentations"] is not None else "direct pass"
        content = (
            f"Algorithm run for {r['kind']} using {r['algorithm']}: matched {r['matched']} students, "
            f"average preference rank {r['avg_rank']}, top-1 choices secured {r['top_choice']}, "
            f"blocking pairs {r['blocking_pairs']}, runtime {r['runtime_ms']} ms ({aug_txt})."
        )
        docs.append({
            "namespace": "algorithm_run",
            "ref_id": f"{r['kind']}:{r['algorithm']}",
            "title": f"{r['algorithm']} ({r['kind']})",
            "content": content,
            "metadata": dict(r),
        })

    # 3. ETL audit grouped summaries
    dql_rows = conn.execute(
        """
        SELECT source, issue, COUNT(*) AS cnt,
               GROUP_CONCAT(DISTINCT COALESCE(raw_value, '') || ' -> ' || COALESCE(cleaned_value, '')) AS samples
        FROM data_quality_log
        GROUP BY source, issue
        ORDER BY cnt DESC
        """
    ).fetchall()
    for r in dql_rows:
        sample_list = (r["samples"] or "").split(",")[:5]
        content = (
            f"ETL data quality log from {r['source']} | issue '{r['issue']}': repaired {r['cnt']} occurrences. "
            f"Sample transformations: {'; '.join(sample_list)}."
        )
        docs.append({
            "namespace": "etl_audit",
            "ref_id": f"{r['source']}:{r['issue']}",
            "title": f"ETL Repair: {r['issue']} ({r['cnt']}x)",
            "content": content,
            "metadata": {"source": r["source"], "issue": r["issue"], "count": r["cnt"]},
        })

    # 4. Opening profiles + fill/applicants
    op_skills_map: dict[int, list[str]] = {}
    for r in conn.execute(
        "SELECT os.opening_id, sk.skill_name FROM opening_skill os JOIN skill sk ON sk.skill_id = os.skill_id ORDER BY sk.skill_name"
    ).fetchall():
        op_skills_map.setdefault(int(r["opening_id"]), []).append(r["skill_name"])

    op_branch_map: dict[int, list[str]] = {}
    for r in conn.execute("SELECT opening_id, branch FROM opening_branch ORDER BY branch").fetchall():
        op_branch_map.setdefault(int(r["opening_id"]), []).append(r["branch"])

    op_rows = conn.execute(
        """
        SELECT o.opening_id, o.org_name, o.kind, o.title, o.domain, o.package_display, o.location,
               o.capacity, o.min_cgpa, o.max_backlogs,
               (SELECT COUNT(*) FROM v_candidate_edges e WHERE e.opening_id = o.opening_id) AS applicants,
               (SELECT COUNT(*) FROM v_allocation_detail d
                 WHERE d.opening_id = o.opening_id AND d.algorithm = 'MinCostMaxFlow') AS mcmf_filled
        FROM opening o
        ORDER BY o.kind, o.org_name
        """
    ).fetchall()
    for o in op_rows:
        oid = int(o["opening_id"])
        skills = ", ".join(op_skills_map.get(oid, [])) or "any"
        branches = ", ".join(op_branch_map.get(oid, [])) or "ALL"
        content = (
            f"Opening {o['org_name']} ({o['kind']} — {o['title'] or 'Role'}), domain {o['domain'] or 'General'}, "
            f"compensation {o['package_display'] or 'N/A'}, location {o['location'] or 'India'}. "
            f"Capacity {o['capacity']} seats (MinCostMaxFlow filled {o['mcmf_filled']}/{o['capacity']}; "
            f"{o['applicants']} eligible preferred applicants). "
            f"Rules: min CGPA {o['min_cgpa']}, max backlogs {o['max_backlogs']}, allowed branches [{branches}], "
            f"required skills [{skills}]."
        )
        docs.append({
            "namespace": "opening",
            "ref_id": f"opening:{oid}",
            "title": f"{o['org_name']} ({o['kind']})",
            "content": content,
            "metadata": {
                "opening_id": oid,
                "org_name": o["org_name"],
                "kind": o["kind"],
                "capacity": o["capacity"],
                "filled": o["mcmf_filled"],
                "applicants": o["applicants"],
                "min_cgpa": o["min_cgpa"],
            },
        })

    # 5. Student profiles + skills + preferences + MinCostMaxFlow/Greedy/GaleShapley seats
    st_skills_map: dict[int, list[str]] = {}
    for r in conn.execute(
        "SELECT ss.student_id, sk.skill_name FROM student_skill ss JOIN skill sk ON sk.skill_id = ss.skill_id ORDER BY sk.skill_name"
    ).fetchall():
        st_skills_map.setdefault(int(r["student_id"]), []).append(r["skill_name"])

    st_alloc_map: dict[int, dict[str, str]] = {}
    for r in conn.execute(
        """
        SELECT d.student_id, d.algorithm, d.kind, o.org_name, d.pref_rank
        FROM v_allocation_detail d
        JOIN opening o ON o.opening_id = d.opening_id
        WHERE d.algorithm IN ('MinCostMaxFlow', 'Greedy', 'GaleShapley')
        """
    ).fetchall():
        rank_txt = f" (#{r['pref_rank']})" if r["pref_rank"] else " (override)"
        st_alloc_map.setdefault(int(r["student_id"]), {})[f"{r['algorithm']}:{r['kind']}"] = (
            f"{r['org_name']}{rank_txt}"
        )

    all_students = conn.execute("SELECT * FROM student ORDER BY branch, cgpa DESC, student_id").fetchall()
    placed_cohorts: dict[tuple[str, str], list[str]] = {}
    placed_ids: dict[tuple[str, str], list[int]] = {}
    for s in all_students:
        sid = int(s["student_id"])
        skills = ", ".join(st_skills_map.get(sid, [])[:5]) or "none"
        alloc_k = st_alloc_map.get(sid, {})
        pl_seat = alloc_k.get("MinCostMaxFlow:PLACEMENT", "Unplaced")
        greedy_pl = alloc_k.get("Greedy:PLACEMENT", "Unplaced")
        in_seat = "Placed" if pl_seat != "Unplaced" else "Unplaced"
        entry = (
            f"{s['roll_no']} {s['name']} (CGPA {s['cgpa']}, BL {s['backlogs']}, "
            f"skills: {skills}, Placement={pl_seat}, Greedy={greedy_pl}, "
            f"Intern={alloc_k.get('MinCostMaxFlow:INTERNSHIP', 'Unplaced')})"
        )
        key = (s["branch"], in_seat)
        placed_cohorts.setdefault(key, []).append(entry)
        placed_ids.setdefault(key, []).append(sid)

    # Guarantee total chunks <= 95 (including fingerprint) so one Gemini batchEmbedContents call fits under 100 RPM.
    remaining_budget = max(6, 94 - len(docs))
    total_student_rows = max(len(all_students), 1)
    chunk_size = max(8, math.ceil(total_student_rows / remaining_budget))
    while sum(math.ceil(len(v) / chunk_size) for v in placed_cohorts.values()) > remaining_budget:
        chunk_size += 1

    for (branch, status_lbl), entries in sorted(placed_cohorts.items()):
        id_list = placed_ids[(branch, status_lbl)]
        for start in range(0, len(entries), chunk_size):
            part = entries[start : start + chunk_size]
            part_ids = id_list[start : start + chunk_size]
            part_idx = start // chunk_size + 1
            content = (
                f"{branch} {status_lbl} Students Batch {part_idx} ({len(part)} students): "
                + "; ".join(part)
            )
            docs.append({
                "namespace": "student",
                "ref_id": f"cohort:{branch}:{status_lbl}:{part_idx}",
                "title": f"{branch} · {status_lbl} Cohort #{part_idx} ({len(part)} students)",
                "content": content,
                "metadata": {
                    "branch": branch,
                    "status": status_lbl,
                    "count": len(part),
                    "student_ids": part_ids,
                },
            })

    # Fingerprint doc so sync checks are O(1)
    fp = _corpus_fingerprint(conn)
    docs.append({
        "namespace": "knowledge",
        "ref_id": "corpus_fingerprint",
        "title": "Corpus Synchronization Fingerprint",
        "content": f"AllocIQ RAG snapshot fingerprint: {fp}. Reflects current SQLite students, openings, ETL logs, and algorithm runs.",
        "metadata": {"fingerprint": fp, "is_system_marker": True},
    })
    return docs


def get_rag_status(conn: sqlite3.Connection) -> dict[str, Any]:
    """Return index counts, active embedding model, staleness, and configured providers."""
    ensure_rag_schema(conn)
    total = conn.execute("SELECT COUNT(*) FROM rag_chunks WHERE ref_id != 'corpus_fingerprint'").fetchone()[0]
    ns_rows = conn.execute(
        "SELECT namespace, COUNT(*) AS cnt FROM rag_chunks WHERE ref_id != 'corpus_fingerprint' GROUP BY namespace"
    ).fetchall()
    model_row = conn.execute(
        "SELECT embedding_model, embedding_dim, MAX(updated_at) AS updated_at FROM rag_chunks WHERE ref_id != 'corpus_fingerprint'"
    ).fetchone()
    fp_row = conn.execute(
        "SELECT metadata_json FROM rag_chunks WHERE namespace = 'knowledge' AND ref_id = 'corpus_fingerprint'"
    ).fetchone()
    stored_fp = json.loads(fp_row["metadata_json"]).get("fingerprint") if fp_row else None
    current_fp = _corpus_fingerprint(conn)

    return {
        "total_chunks": total,
        "namespaces": {r["namespace"]: r["cnt"] for r in ns_rows},
        "embedding_model": model_row["embedding_model"] if model_row and model_row["embedding_model"] else "none",
        "embedding_dim": int(model_row["embedding_dim"]) if model_row and model_row["embedding_dim"] else RAG_EMBED_DIM,
        "updated_at": model_row["updated_at"] if model_row else None,
        "is_stale": (total == 0) or (stored_fp != current_fp),
        "providers": {
            "gemini_configured": bool(os.environ.get("GEMINI_API_KEY")),
            "openai_configured": bool(os.environ.get("OPENAI_API_KEY")),
        },
    }


def reindex_rag_store(
    conn: sqlite3.Connection,
    mode: str = "auto",
) -> dict[str, Any]:
    """Rebuild SQLite rag_chunks vector table using neural embeddings (Gemini/OpenAI) or local hashing."""
    t0 = time.perf_counter()
    ensure_rag_schema(conn)
    docs = build_rag_documents(conn)
    texts = [d["content"] for d in docs]

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()

    chosen_model = "local-hash-256"
    vectors: list[list[float]] | None = None
    notes: list[str] = []

    if mode in ("auto", "gemini") and gemini_key:
        try:
            vectors = _embed_gemini_batch(texts, gemini_key, task_type="RETRIEVAL_DOCUMENT", dim=RAG_EMBED_DIM)
            chosen_model = GEMINI_EMBED_MODEL
            _EMBED_COOLDOWN_UNTIL.pop("gemini", None)
        except Exception as exc:
            _EMBED_COOLDOWN_UNTIL["gemini"] = time.time() + 120.0
            notes.append(f"Gemini embedding unavailable ({exc}); falling back.")

    if vectors is None and mode in ("auto", "openai") and openai_key:
        try:
            vectors = _embed_openai_batch(texts, openai_key, dim=RAG_EMBED_DIM)
            chosen_model = OPENAI_EMBED_MODEL
            _EMBED_COOLDOWN_UNTIL.pop("openai", None)
        except Exception as exc:
            _EMBED_COOLDOWN_UNTIL["openai"] = time.time() + 120.0
            notes.append(f"OpenAI embedding unavailable ({exc}); falling back.")

    if vectors is None:
        vectors = [local_hash_embedding(t, dim=RAG_EMBED_DIM) for t in texts]
        chosen_model = "local-hash-256"

    conn.execute("DELETE FROM rag_chunks")
    conn.executemany(
        """
        INSERT INTO rag_chunks(namespace, ref_id, title, content, metadata_json, embedding_model, embedding_dim, embedding_blob)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [
            (
                d["namespace"],
                d["ref_id"],
                d["title"],
                d["content"],
                json.dumps(d["metadata"], ensure_ascii=False),
                chosen_model,
                RAG_EMBED_DIM,
                _pack_vector(vec),
            )
            for d, vec in zip(docs, vectors)
        ],
    )
    conn.commit()
    duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    status = get_rag_status(conn)
    status["duration_ms"] = duration_ms
    status["notes"] = notes
    return status


def ensure_rag_populated(conn: sqlite3.Connection, prefer_neural: bool = False) -> dict[str, Any]:
    """Ensure vector DB exists and matches the current SQLite state."""
    status = get_rag_status(conn)
    now = time.time()
    gemini_ready = bool(os.environ.get("GEMINI_API_KEY")) and now >= _EMBED_COOLDOWN_UNTIL.get("gemini", 0.0)
    openai_ready = bool(os.environ.get("OPENAI_API_KEY")) and now >= _EMBED_COOLDOWN_UNTIL.get("openai", 0.0)
    if status["is_stale"] or (
        prefer_neural
        and status["embedding_model"] == "local-hash-256"
        and (gemini_ready or openai_ready)
    ):
        return reindex_rag_store(conn, mode="auto" if prefer_neural else "local")
    return status


def hybrid_vector_search(
    conn: sqlite3.Connection,
    query: str,
    top_k: int = 8,
    namespace: str | None = None,
    prefer_neural: bool = True,
) -> dict[str, Any]:
    """Retrieve top-k chunks by cosine similarity + lexical token overlap + exact entity boost."""
    t0 = time.perf_counter()
    status = ensure_rag_populated(conn, prefer_neural=prefer_neural)
    stored_model = status["embedding_model"]
    stored_dim = status["embedding_dim"]

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()

    query_model = "local-hash-256"
    q_vec: list[float] | None = None
    if stored_model == GEMINI_EMBED_MODEL and gemini_key:
        try:
            q_vec = _embed_gemini_query(query, gemini_key, dim=stored_dim)
            query_model = GEMINI_EMBED_MODEL
        except Exception:
            q_vec = None
    elif stored_model == OPENAI_EMBED_MODEL and openai_key:
        try:
            q_vec = _embed_openai_batch([query], openai_key, dim=stored_dim)[0]
            query_model = OPENAI_EMBED_MODEL
        except Exception:
            q_vec = None

    if q_vec is None:
        q_vec = local_hash_embedding(query, dim=stored_dim)
        query_model = "local-hash-256"

    use_vector_cosine = (query_model == stored_model)
    sql = (
        "SELECT chunk_id, namespace, ref_id, title, content, metadata_json, embedding_dim, embedding_blob "
        "FROM rag_chunks WHERE ref_id != 'corpus_fingerprint'"
    )
    params: list[Any] = []
    if namespace:
        sql += " AND namespace = ?"
        params.append(namespace)

    rows = conn.execute(sql, params).fetchall()
    q_lower = query.lower()
    q_tokens = {t for t in _TOKEN_RE.findall(q_lower) if len(t) >= 2}

    scored: list[dict[str, Any]] = []
    for r in rows:
        content = r["content"]
        title = r["title"]
        c_lower = f"{title} {content}".lower()

        cos = 0.0
        if use_vector_cosine:
            c_vec = _unpack_vector(r["embedding_blob"], int(r["embedding_dim"]))
            cos = sum(a * b for a, b in zip(q_vec, c_vec))
        else:
            # Cross-model fallback if query embedder fell back to local
            c_local = local_hash_embedding(content, dim=RAG_EMBED_DIM)
            cos = sum(a * b for a, b in zip(q_vec, c_local))

        # Lexical token overlap & exact entity match boost
        c_tokens = set(_TOKEN_RE.findall(c_lower))
        overlap = len(q_tokens & c_tokens) / max(len(q_tokens), 1) if q_tokens else 0.0
        title_hit = 0.15 if any(len(t) >= 3 and t in title.lower() for t in q_tokens) else 0.0
        phrase_hit = 0.2 if (len(q_lower.strip()) >= 4 and q_lower.strip() in c_lower) else 0.0

        final_score = 0.65 * max(cos, 0.0) + 0.35 * overlap + title_hit + phrase_hit
        scored.append({
            "chunk_id": int(r["chunk_id"]),
            "namespace": r["namespace"],
            "ref_id": r["ref_id"],
            "title": title,
            "content": content,
            "metadata": json.loads(r["metadata_json"]),
            "score": round(final_score, 4),
            "cosine_score": round(cos, 4),
            "lexical_score": round(overlap, 4),
        })

    scored.sort(key=lambda x: x["score"], reverse=True)
    return {
        "query": query,
        "index_model": stored_model,
        "query_model": query_model,
        "total_searched": len(rows),
        "retrieval_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        "hits": scored[:top_k],
    }
