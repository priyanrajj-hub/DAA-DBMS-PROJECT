# AllocIQ — Bipartite Matching Placement & Allocation System

[![Live App on Vercel](https://img.shields.io/badge/Live%20App-allociq.vercel.app-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://allociq.vercel.app)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)](#architecture)
[![React + TypeScript](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-3178C6?style=for-the-badge&logo=react&logoColor=white)](#architecture)
[![SQLite 3NF + Vector DB](https://img.shields.io/badge/Database-SQLite%203NF%20%2B%20Vector%20DB-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](#database-design-3nf-schema--er-diagram)

> **Live Vercel App**: [`https://allociq.vercel.app`](https://allociq.vercel.app)  
> **DBMS + DAA + Career Platform** · Full-stack college allocation engine assigning ~150 students across **Placements**, **Internships**, and **Faculty Projects** under seat capacities and multi-criteria rules — extended with a **Supabase-backed Career Platform** (ATS estimator & improvement plan, skill gap roadmaps, GitHub/portfolio/LinkedIn-PDF audits, LeetCode live stats, HR workspace with live multi-signal candidate scan, assessments, messaging, and 1-click calls).

AllocIQ ingests deliberately messy ("unstructured") student CSVs and opening JSONs—or **live real-world placement CSVs fetched directly from GitHub/URLs**—into a **3NF SQLite database** guarded by **capacity triggers**, enriches openings with **real company logos, domains, roles, locations, and CTC/stipend metadata**, indexes cohorts, openings, solver metrics, and ETL audit logs in an embedded **SQLite Vector DB (`rag_chunks`)**, models allocation as a **capacitated bipartite flow network** solved by **6 pure-Python algorithms** (zero `networkx` or `ortools` in core algorithms), and presents a clean **10-screen editorial React Flow workbench** featuring **Pipeline Intelligence** what-if simulations, a **RAG + Read-Only SQL Placement Advisor**, and a **step-through augmenting path visualizer**.

---

## Five Separate Role Portals

AllocIQ now runs as **5 distinct, role-isolated portals** accessible from the **Portal Hub (`#portals`)**, each with its own dedicated sidebar navigation, hash route, and database-enforced RBAC (`public.user_role` + Postgres Row Level Security via migration `0014_professor_principal_roles.sql`):

| Portal | Route | Authorized DB Roles | Core Capabilities |
| :--- | :--- | :--- | :--- |
| **Student Portal** | `#portal/student` | `student` *(previewable signed out)*, `principal`, `admin` | Resume ATS & LinkedIn PDF Audit, Skill Gap Roadmap, Portfolio/GitHub Audit, Interview Bank & RAG (`14.008`), Adaptive AI Interviewer (`14.009`), 400+ Live Jobs, Assessments, HR Connect, Profile & Accounts |
| **Professor / Trainer Portal** | `#portal/professor` | `professor`, `trainer`, `coordinator`, `placement_officer`, `principal`, `admin` | Interview Experience Moderation & Reports (`14.008`), AI Interview Practice Config & Dept Analytics (`14.009`), Faculty Project Openings, Student Roster, AI Advisor |
| **HR / Recruiter Portal** | `#portal/hr` | `hr` (`hr_status = verified`), `admin` | Job Postings & Opt-In Applicants, Fair 5-Signal Live Candidate Scan, Timed Auto-Graded Assessments, HR Connect (`tel:`, WebRTC, Jitsi, Email/`mailto:`, `.ics`) |
| **Hiring / Placement Officer Portal** | `#portal/officer` | `placement_officer`, `admin` | DAA/DBMS Allocation Engine (6 solvers), Matching Lab, Compare, Data Studio & ETL, Manual Override & PIN Lock, AI Interview Console (`14.009`), Repo Governance (`14.008`), SQL Console, Security & Audit, Exports, User Roles (`admin`) |
| **Principal / Management Portal** | `#portal/principal` | `principal`, `admin` | Executive Placement KPIs, Algorithm Benchmarks, AI Intelligence, Cohort Readiness (`14.009`), Repo Insights (`14.008`), Executive Reports, Security & Audit, Role Governance (`admin`) |

*(A read-only public DAA + DBMS demo remains reachable from the Portal Hub for `#dashboard`, `#matching-lab`, and `#compare` without signing in.)*

---

## Architecture

```mermaid
flowchart LR
    RAW["Messy Raw Files<br/>students_raw.csv + openings_raw.json"] --> ETL["ETL Pipeline (etl/)<br/>Word-boundary Regex + difflib + Median Imputation"]
    ETL --> LOG["data_quality_log<br/>(1,425 audited repairs)"]
    ETL --> DB["SQLite 3NF Database<br/>data/placement.db"]
    DB --> VIEWS["SQL Views<br/>v_candidate_edges, v_opening_fill_rate, ..."]
    VIEWS --> ALG["Pure Python Solvers (core/algorithms/)<br/>FlowNet: Greedy, FF, EK, Dinic, MCMF, Gale-Shapley"]
    ALG --> DB
    DB --> VEC["SQLite Vector DB + Pipeline Intelligence (core/ai/)<br/>rag_chunks (256-d) + Counterfactual Flow Simulator"]
    VEC --> API["FastAPI REST API (api/)<br/>Read-only SQL Console + RAG Chat + Triggered Overrides"]
    API --> UI["React + Vite + TypeScript UI (frontend/)<br/>10 Screens · Light/Dark · Recharts + React Flow"]
```

---

## Repository Structure

```text
DAA-DBMS-PROJECT/
├── api/                     # FastAPI app, Pydantic schemas, modular route handlers
│   ├── main.py              # Lifespan auto-seeding + security headers + JSON 404 + SPA serving
│   ├── schemas.py
│   └── routes/              # Core matching/SQL + auth, admin, career, profile, roadmap,
│                            # portfolio, hr, comms, assessments
├── core/
│   ├── config.py            # Canonical skill/branch alias dictionaries & paths
│   ├── auth.py              # Supabase JWKS/HS256 JWT verification & DB-backed RBAC
│   ├── rate_limit.py        # Atomic Postgres RPC rate limiting (with local fallback)
│   ├── supabase_client.py   # PostgREST & Storage signed-URL helpers
│   ├── career/              # ATS scorer + improvement plan, resume parser, market data,
│   │                        # LeetCode GraphQL, GitHub/portfolio reviewer, candidate scan,
│   │                        # LinkedIn PDF auditor, bias-free ranker, .ics & email helpers
│   ├── ai/                  # Embedded SQLite Vector DB, Pipeline Intelligence & RAG Agent
│   │   ├── vector_store.py  # rag_chunks 256-d hybrid vector + lexical search & indexing
│   │   ├── intelligence.py  # Unplaced root-cause diagnostics & counterfactual MCMF simulator
│   │   └── chat_engine.py   # Multi-provider (Gemini / OpenAI / fallback) SQL-tooled RAG advisor
│   └── algorithms/          # Pure Python DAA engine (no networkx / ortools)
│       ├── flow_net.py      # Shared residual network FlowNet (edges i and i^1)
│       ├── solvers.py       # Greedy, Ford-Fulkerson (+ step tracer), EK, Dinic, MCMF, GS
│       ├── evaluator.py     # Validation, blocking pairs count, metrics
│       └── benchmark.py     # Scalability benchmark (100 -> 3,200 students)
├── supabase/
│   ├── migrations/          # 0001_auth_and_security.sql .. 0012_contact_phone.sql
│   ├── schema.sql           # Master include script
│   ├── seed_demo.sql        # Clearly labelled demo seed data
│   └── tests/rls_test.sql   # Rollback-safe RLS isolation verification script
├── db/
│   └── database.py          # RW & strict read-only (set_authorizer) SQLite connections & seeding
├── etl/
│   ├── generator.py         # Seeded messy generator (150 students + 8 duplicates, 42 openings)
│   ├── cleaner.py           # Pure regex/difflib/imputation parsers
│   └── pipeline.py          # Side-by-side preview builder + 3NF loader + audit logger
├── sql/
│   ├── schema.sql           # 3NF tables, CHECK constraints, FKs, composite PKs, triggers, indexes
│   ├── views.sql            # 9 analytical & bipartite graph SQL views
│   └── queries.sql          # 10 nested/correlated SQL report queries (Q1..Q10)
├── frontend/                # React 19 + Vite + TypeScript + Tailwind CSS + Recharts + React Flow
├── tests/                   # Pytest suite (200-instance brute-force proofs, ETL, triggers, API)
├── docs/ARCHITECTURE.md     # Extended architecture & PostgreSQL migration notes
├── data/                    # Generated raw files and SQLite database (placement.db)
├── results/                 # Exported comparison, query output, and benchmark CSV/JSON
├── Dockerfile               # Multi-stage production container (Node build + FastAPI runtime)
├── Makefile                 # make dev | make run | make test | make benchmark
└── run.py                   # Single-command launcher
```

---

## How to Run

### 1. Single-Command Production Launch (Recommended)
Seeds `data/placement.db` on first run (if absent), builds `frontend/dist` if missing, and serves both the FastAPI API and React SPA on **http://127.0.0.1:8000**:

```bash
pip install -r requirements.txt
python run.py
```

### 2. Development Mode (Hot-Reload Backend + Vite Dev Server)
Runs FastAPI on `:8000` and Vite on `:5173` (with `/api` proxied cleanly):

```bash
make dev
# or: python run.py --dev
```

### 3. Run All Correctness, ETL, Trigger & API Tests
```bash
python -m pytest -v
```

### 4. Run Scalability Benchmark (100 → 3,200 students)
```bash
python -m core.algorithms.benchmark
```

### 5. Docker
```bash
docker build -t allociq .
docker run -p 8000:8000 allociq
```

### 6. AI Chatbot, Vector DB (`rag_chunks`) & Pipeline Intelligence
AllocIQ auto-loads environment variables from a gitignored `.env` / `.env.local` locally (or Vercel Secret env vars in production) with automatic provider fallback:
- `GEMINI_API_KEY`: Gemini AI Studio key for grounded chat (`gemini-3.5-flash-lite`) with autonomous read-only SQL function calling (`run_readonly_sql`) + neural embeddings (`gemini-embedding-001`, 256-d).
- `OPENAI_API_KEY`: Optional fallback / selectable OpenAI key (`gpt-4o-mini` + `text-embedding-3-small`).
- When external APIs are unconfigured or rate-limited, `rag_chunks` runs seamlessly on deterministic `local-hash-256` L2-normalized hybrid cosine + lexical search (`< 5 ms`).

---

## Design Decisions

1. **Pure-Python Residual Network (`FlowNet`)**: Every flow algorithm shares a flat adjacency-list residual graph where edge `i` and `i ^ 1` are forward/backward partners. No external graph or LP libraries (`networkx`, `ortools`) are used so every line is explainable in a viva.
2. **Latest-Run Scoping in SQL Views**: `v_latest_algo_run` scopes `v_allocation_detail`, `v_final_allocation`, `v_opening_fill_rate`, and `v_algo_comparison` to the most recent `run_id` per `(algorithm, kind)` so re-running solvers in Matching Lab never produces duplicate counts in reporting views.
3. **Dual Capacity Triggers (`INSERT` & `UPDATE`)**: Both `trg_capacity` (`BEFORE INSERT ON allocation`) and `trg_capacity_update` (`BEFORE UPDATE OF opening_id, run_id ON allocation`) enforce opening capacities inside SQLite so neither fresh placements nor manual override reassignments can ever exceed an opening's `capacity`.
4. **Strict Read-Only SQL Console**: In addition to rejecting mutation keywords and multi-statement strings, the SQL Console opens SQLite in URI `?mode=ro` with a C-level `sqlite3.Connection.set_authorizer` callback permitting only `SELECT`, `READ`, and scalar functions.
5. **Step-Through Subgraph Focusing**: In Matching Lab's Ford-Fulkerson step-through mode, a toggleable *Focus active path* view spotlights the nodes and residual edges participating in the active augmenting path alongside `S` and `T`, keeping node text, live seat dots (`●●●●○`), and backward re-routing badges (`rev: 1->0`) crisp and readable even on a 150-student dataset.
6. **PostgreSQL Portability**: `sql/schema.sql` uses standard relational SQL. Moving to PostgreSQL only requires replacing `AUTOINCREMENT` with `GENERATED ALWAYS AS IDENTITY`, omitting `PRAGMA foreign_keys = ON`, and converting the two SQLite `BEFORE INSERT/UPDATE` triggers into a PL/pgSQL trigger function.

---

## Unstructured Data & ETL Pipeline (`etl/`)

`etl/generator.py` writes seeded (`seed=42`) messy files:
- `data/raw/students_raw.csv` (158 rows = 150 students + 8 degraded duplicates): mixed CGPA (`"7.84"`, `"7,84"`, `"78.4%"`, `"78.4"`, `"N/A"`, `"-"`), messy branch names (`"C.S.E"`, `"computer science & engg"`, `"Electrical "`), mixed-case/spaced roll numbers, text backlogs (`"none"`, `"NIL"`), free-text resumes with skill aliases (`py`, `cpp`, `postgres`, `scikit-learn`) plus decoy terms (`javascript` must not match `java`), and typo-ridden free-text preference chains (`"GOOGLE then Zoho | tcs -> Wipro"`).
- `data/raw/openings_raw.json` (42 openings: 20 placement, 12 internship, 10 project, every opening capacity `> 1`): inconsistent JSON keys (`company` / `Company Name` / `org`, `cgpa_cutoff` / `min cgpa`, `vacancies` / `seats`) and values (`">=7.5"`, `"7,5+"`, `"4 seats"`, `"up to 1"`, `"all branches"`).

`etl/cleaner.py` & `etl/pipeline.py` normalize all records into 3NF SQLite and log **1,425 audited repairs** across **13 issue types** into `data_quality_log` (including `skill_alias_mapped`, `inconsistent_key_mapped`, `fuzzy_company_matched` via `difflib` at cutoff `0.75`, `branch_normalized`, `roll_no_normalized`, `backlog_text_parsed`, `kind_normalized`, `cutoff_text_parsed`, `comma_decimal_fixed`, `percent_converted_to_cgpa`, `missing_cgpa_imputed_branch_median`, `capacity_text_parsed`, and `duplicate_student`).

In **Data Studio**, users can also:
- Upload custom CSV/JSON files, preview messy vs cleaned rows side by side, and click **Clean & Load**.
- Fetch **real online datasets** (`etl/online_adapter.py`) such as the 215-record public campus recruitment CSV from GitHub (`Placement_Data_Full_Class.csv`) or any custom CSV/JSON URL.
- Inspect real company logos, domains, roles, locations, and CTC/stipend packages enriched via `core/org_metadata.py`.

---

## Database Design (3NF Schema & ER Diagram)

Tables normalized to **3NF**: `student`, `skill`, `student_skill`, `opening`, `opening_skill`, `opening_branch`, `preference`, `algo_run`, `allocation`, `data_quality_log`.

```mermaid
erDiagram
    STUDENT {
        int student_id PK
        text roll_no UK
        text name
        text branch
        real cgpa
        int cgpa_imputed
        int backlogs
        text resume_text
    }
    SKILL {
        int skill_id PK
        text skill_name UK
    }
    STUDENT_SKILL {
        int student_id PK,FK
        int skill_id PK,FK
    }
    OPENING {
        int opening_id PK
        text org_name
        text kind
        text title
        int capacity
        real min_cgpa
        int max_backlogs
    }
    OPENING_SKILL {
        int opening_id PK,FK
        int skill_id PK,FK
    }
    OPENING_BRANCH {
        int opening_id PK,FK
        text branch PK
    }
    PREFERENCE {
        int student_id PK,FK
        int opening_id PK,FK
        int rank
    }
    ALGO_RUN {
        int run_id PK
        text algorithm
        text kind
        int matched
        real avg_rank
        int top_choice
        int blocking_pairs
        real runtime_ms
        int augmentations
        text created_at
    }
    ALLOCATION {
        int run_id PK,FK
        int student_id PK,FK
        int opening_id FK
        int is_manual_override
    }
    DATA_QUALITY_LOG {
        int log_id PK
        text source
        text issue
        text detail
        text raw_value
        text cleaned_value
    }

    STUDENT ||--o{ STUDENT_SKILL : "has"
    SKILL ||--o{ STUDENT_SKILL : "referenced by"
    OPENING ||--o{ OPENING_SKILL : "requires"
    SKILL ||--o{ OPENING_SKILL : "demanded by"
    OPENING ||--o{ OPENING_BRANCH : "allows"
    STUDENT ||--o{ PREFERENCE : "ranks"
    OPENING ||--o{ PREFERENCE : "ranked by"
    ALGO_RUN ||--o{ ALLOCATION : "records"
    STUDENT ||--o{ ALLOCATION : "assigned in"
    OPENING ||--o{ ALLOCATION : "allocates"
```

### SQL Views & 10 Report Queries
- **Views (`sql/views.sql`)**: `v_edge_raw`, `v_candidate_edges` (`score = 50 * skill_coverage + 5 * cgpa`), `v_latest_algo_run`, `v_allocation_detail`, `v_final_allocation`, `v_opening_fill_rate`, `v_unplaced_students`, `v_branch_placement`, `v_algo_comparison`.
- **Report Queries (`sql/queries.sql`)**: 10 nested/correlated SQL queries using correlated subqueries (`Q1`), `NOT EXISTS` (`Q2`), nested aggregates (`Q3`), `IN` (`Q5`, `Q6`), subquery in `HAVING` (`Q7`), `EXCEPT` (`Q8`: students placed by max-flow but missed by greedy), and derived tables (`Q9`).

---

## Algorithms & Complexity (`core/algorithms/`)

Flow network construction: `Source --(1)--> Student --(1)--> Opening --(capacity)--> Sink`.  
Min-Cost edge weight: `cost = 10 * student_rank + (100 - company_score) // 4`.

| Algorithm | Strategy | Time Complexity | Optimal Cardinality? | Preference / Stability Property |
|---|---|---|---|---|
| **Greedy Baseline** | Highest CGPA picks first free rank | `O(S log S + E)` | No | Locally greedy; blocks downstream students |
| **Ford-Fulkerson** | DFS augmenting paths (with step tracer) | `O(E · F)` (`F ≤ S`) | Yes | Arbitrary DFS tie-breaking |
| **Edmonds-Karp** | BFS shortest augmenting paths | `O(V · E²)` | Yes | Polynomial independent of capacities |
| **Dinic** | Level graph + blocking flow DFS | `O(E · √V)` on unit bipartite graphs | Yes | Fastest max-flow at scale |
| **Min-Cost Max-Flow** | Successive shortest paths (SPFA + SLF) | `O(F · V · E)` | Yes | Cheapest total preference + quality cost |
| **Gale-Shapley** | Student-proposing deferred acceptance | `O(E)` proposals | No | **0 blocking pairs** (student-optimal stable) |

---

## Experimental Results (Seed 42 · 150 Students · 42 Openings · 201 Total Seats)

### Placement (20 Openings, 108 Seats)

| Algorithm | Matched | Avg Rank | #1 Choices | Blocking Pairs | Runtime (ms) |
|---|---:|---:|---:|---:|---:|
| Greedy | 74 | 2.85 | 20 | 17 | 0.041 |
| Gale-Shapley | 75 | 2.92 | 23 | **0** | 0.062 |
| Ford-Fulkerson | **88** | 3.84 | 10 | 51 | 0.974 |
| Edmonds-Karp | **88** | 3.64 | 13 | 45 | 1.653 |
| Dinic | **88** | 3.64 | 13 | 45 | 0.390 |
| Min-Cost Max-Flow | **88** | **3.23** | 15 | 35 | 5.521 |

- **Internship (12 openings, 56 seats)**: Max-flow & MCMF match **47** students (`avg_rank 2.36` on MCMF) vs Greedy **42** and Gale-Shapley **44** (`0` blocking pairs).
- **Project (10 openings, 37 seats)**: All solvers fill all **37** seats; Min-Cost Max-Flow raises #1 choices from **12** (DFS FF) and **19** (Greedy) to **32** (`avg_rank 1.16`).
- **Key Takeaway**: Max-flow seats **14 more students (+18.9%)** than Greedy in Placement (`88` vs `74`). Among maximum-cardinality allocations, Min-Cost Max-Flow lowers average preference rank from `3.84` down to `3.23`.

### Scalability Benchmark (Synthetic Bipartite Instances, `openings = n/8`, `degree = 6`, `capacity = 6`)

| Students | Edges | Greedy (ms) | Gale-Shapley (ms) | Dinic (ms) | Ford-Fulkerson (ms) | Edmonds-Karp (ms) | Min-Cost Max-Flow (ms) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 600 | 0.040 | 0.136 | 0.507 | 0.951 | 2.097 | 6.681 |
| 200 | 1,200 | 0.061 | 0.284 | 0.907 | 2.655 | 7.918 | 26.842 |
| 400 | 2,400 | 0.134 | 0.599 | 1.806 | 8.711 | 32.446 | 113.624 |
| 800 | 4,800 | 0.280 | 2.016 | 3.955 | 30.692 | 126.716 | 437.344 |
| 1,600 | 9,600 | 0.937 | 3.201 | 8.367 | 174.295 | 503.194 | 2,714.195 |
| 3,200 | 19,200 | 1.405 | 11.343 | **20.333** | 620.045 | 2,634.493 | 13,377.037 |

At 3,200 students (19,200 candidate edges), **Dinic finishes in 20.3 ms** — **30× faster than Ford-Fulkerson** and **129× faster than Edmonds-Karp**.

---

## Viva Q&A

1. **Why is bipartite matching a max-flow problem?**  
   Because all edge capacities (`1` on `S -> student` and `student -> opening`, integer `c` on `opening -> T`) are integers. By the **Integrality Theorem**, an integral maximum `s-t` flow corresponds 1-to-1 to a valid maximum-cardinality assignment where every student gets at most 1 seat and every opening receives at most `c` students.
2. **Why does Greedy fail?**  
   Greedy locks high-CGPA students into their first available slot without backtracking. An early student may consume the *only* eligible seat of a constrained student, even though the early student had alternate openings available. Augmenting paths use **backward residual edges** to re-route earlier placements and unlock strictly more total seats (`88` vs `74`).
3. **Max-Flow vs Stable Matching (Gale-Shapley)?**  
   They optimize fundamentally different objectives: **Max-Flow** maximizes *total seats filled* (`88`), even if some student–company pairs would mutually prefer each other (`35`–`51` blocking pairs). **Gale-Shapley** eliminates *all blocking pairs* (`0` blocking pairs) so no pair wants to defect, at the expense of leaving `13` fewer students placed in Placement (`75` vs `88`).
4. **Why Dinic here?**  
   Our network has unit-capacity edges from `S` into students and between students and openings. On unit-capacity bipartite networks, Dinic's blocking-flow phases bound the maximum phase length to `O(√V)`, tightening runtime from `O(V²E)` down to **`O(E · √V)`** (`20.3 ms` for 3,200 students).
5. **Why Min-Cost Max-Flow?**  
   Standard max-flow treats every maximum-cardinality matching equally, often yielding poor average preference ranks (`3.84` for DFS Ford-Fulkerson). Assigning edge cost `10·rank + (100 - score)//4` guarantees we pick the **best preference satisfaction among all maximum-cardinality solutions** (`avg_rank 3.23`).
6. **How does the database itself prevent over-allocation?**  
   Both `trg_capacity` (`BEFORE INSERT`) and `trg_capacity_update` (`BEFORE UPDATE`) execute inside SQLite on `allocation`. Even if application code attempts a manual override into a full opening, SQLite raises an `IntegrityError` (`capacity exceeded for opening`) and aborts the transaction.

---

## Resume Bullet

> **AllocIQ — Bipartite Matching Placement & Allocation System** *(Python, FastAPI, SQLite, React, TypeScript)*  
> Engineered an end-to-end allocation platform that cleans messy free-text resumes and inconsistent JSON schemas into a trigger-guarded 3NF SQL database (1,425 audited repairs), implements 6 matching/flow solvers from scratch (placing **18.9% more students** than a greedy baseline; **Dinic 30× faster** than Ford-Fulkerson at 3,200 students), and provides an interactive React Flow augmenting-path stepper verified against brute force on 200 random instances.

---

## Deploying to Production (Vercel Full-Stack Included)

AllocIQ ships ready for **single-project full-stack deployment on Vercel** via [`vercel.json`](vercel.json) and [`api/index.py`](api/index.py):
- **Frontend**: Builds `frontend/` (`npm run build`) and serves `frontend/dist` directly from Vercel's CDN.
- **Backend**: Serves all `/api/*` FastAPI routes as a Python Serverless Function (`api/index.py`), automatically seeding a writable SQLite DB at `/tmp/allociq_data/placement.db` on cold start from bundled `data/raw/`.
- Deploy with one command:
  ```bash
  vercel deploy --prod --yes
  ```
- Alternatively, deploy the included `Dockerfile` on **Render** or **Railway**.

---

## Career Platform Extension (Phases 1–11, Live on `main`)

In addition to the SQLite 3NF allocation engine and SQL Console, AllocIQ runs a Supabase-backed Career Platform (migrations `0001`–`0012` applied live, **69/69 pytest passing**, zero `anon` advisor warnings):

- **Accounts, RBAC & Security (`0001`, `0009`, `0010`)**: `student`, `hr` (admin-verified only), and `admin` roles; strict RLS with `(select auth.uid())` and covering FK indexes on every table and private storage bucket (`resumes`, `chat-attachments`); FastAPI JWKS/HS256 JWT verification; atomic Postgres RPC rate limiting; `AUTH_MODE=supabase` enforced on Vercel; `anon` execute revoked on all `SECURITY DEFINER` helpers/RPCs.
- **Student Profile & Connected Accounts (`0002`, `0011`, `0012`)**: Education, skills, projects, certificates, versioned private PDF/DOCX/TXT resume storage, explicit AI-processing consent, **Delete My Data**, and opt-in **Connected Accounts** (`contact_email`, `contact_phone`, LinkedIn, Instagram, GitHub, Portfolio, and live-verified **LeetCode** username via public GraphQL — zero scraping).
- **Resume ATS Estimator, Improvement Plan & LinkedIn Export Audit (`0003`)**: PDF/DOCX/TXT parsing with zip-bomb guards, 4-part score breakdown (*Format, Keywords, Impact, Role Match*) with evidence, pasted JD comparison, **weight-grounded ATS Improvement Areas & projected score** with copyable action templates, zero-fabrication bullet rewrites, score history chart (*estimate only*), optional consent-gated Gemini review, and **LinkedIn "Save to PDF" / text export audit** (zero scraping of `linkedin.com`).
- **Skill Gap & Weekly Roadmap (`0004`)**: Remotive live jobs (6h persistent cache), O\*NET subset (CC BY 4.0), European Commission ESCO API, and optional official Adzuna India API (env-gated). Week-by-week plan with verified free resource links and progress tracking.
- **Project & Portfolio Review (`0005`)**: Official GitHub REST API checks for both repositories and user profiles (languages, stars, README, tests, CI, license, commits) + PageSpeed Insights mobile audit + SSRF-safe bounded broken-link checker.
- **HR Workspace, Live Candidate Scan & Direct Calling (`0006`, `0008`, `0011`, `0012`)**: Verified-HR job posting, opt-in applications, CSV export (formula-injection safe), private notes, status transitions, explainable bias-free ranking (human decides every hire), **Live Multi-Signal Candidate Scan** (Resume ATS vs Job + GitHub + Portfolio + LeetCode + LinkedIn URL check in one click), **1-click Call (`tel:`)**, in-app **Video Call** (`WebRTC` + `incoming_call` notification + **Jitsi Call** fallback), and inline **Send Email** (Resend when configured, otherwise in-app notification + `mailto:`).
- **In-App Technical & Coding Assessments (`0011`)**: HR assessment builder (1-click **DSA & SQL Screening** template, MCQ / coding / short answer, LeetCode problem links, private grading rubrics) + timed student test-taker + cheat-proof server-side MCQ grading RPC (`submit_assessment`) with HR/admin-only `assessment_answer_keys`.
- **Messaging, Interviews & Notifications (`0007`)**: Realtime chat with unread counts, attachments, block/report controls, timezone-aware `.ics` interview invites, WebRTC + Jitsi video calls (`Permissions-Policy: camera=(self), microphone=(self)`), and in-app + optional Resend email notifications.
- **Environment variables**: Copy [`.env.example`](.env.example) to `.env.local` (never expose `SUPABASE_SERVICE_ROLE_KEY` with a `VITE_` prefix).

- **Recent Release History**:
  - [PR #1](https://github.com/priyanrajj-hub/DAA-DBMS-PROJECT/pull/1): Career Platform (Phases 1–9) & RPC grant hardening (`0001`–`0009`)
  - [PR #2](https://github.com/priyanrajj-hub/DAA-DBMS-PROJECT/pull/2): QA bug fixes, dark-mode ReactFlow Controls/MiniMap, mobile overflow fix, authenticated exports, WebRTC glare fix & RLS perf/FK indexes (`0010`)
  - [PR #3](https://github.com/priyanrajj-hub/DAA-DBMS-PROJECT/pull/3): Connected accounts (LinkedIn, Instagram, Email, live LeetCode GraphQL), HR email fallback & server-graded HR Assessments (`0011`)
  - [PR #4](https://github.com/priyanrajj-hub/DAA-DBMS-PROJECT/pull/4): Direct HR calling (`tel:`, WebRTC, Jitsi), live 5-signal candidate scan, LinkedIn PDF/text export audit & ATS improvement plan (`0012`)
  - [PR #5](https://github.com/priyanrajj-hub/DAA-DBMS-PROJECT/pull/5): Live real-world market jobs pool (**400+ postings** from Jobicy, Arbeitnow & Remotive, cached 6h)
  - [PR #6](https://github.com/priyanrajj-hub/DAA-DBMS-PROJECT/pull/6): SAH Problems **14.008** (Interview Experience Repository & RAG) & **14.009** (Adaptive IRT AI Interviewer, `0013`)

### SAH 2026 Placement & Careers Suite (Problems 14.008 & 14.009)
- **Problem 14.008 (`SAH/2026/S-4/0025`) — Interview Experience Repository & AI Prep Assistant**:
  - Structured multi-round submission (`Online Assessment | Coding | Technical | System Design | Managerial | HR`), auto-anonymization (strips emails, phones, social links, roll numbers, self-identifying names), Postgres `tsvector` + GIN search, moderation workflow, company- and role-wise reports + formula-safe CSV export.
  - **Hybrid RRF (Lexical + Dense Hash Vector) RAG** with strict abstention guard (`insufficient_data` when no reliable match exists), inline `[Source #N]` citations, optional consent-gated Gemini synthesis, and interactive **Practice Q&A** BARS scoring directly on any historical question.
- **Problem 14.009 (`SAH/2026/S-4/018`) — Adaptive AI Interview & Evaluation Platform**:
  - Expanded RBAC roles (`student`, `hr`, `trainer`, `coordinator`, `placement_officer`, `admin`), Placement Cell JD configurator, **1PL Rasch IRT** adaptive difficulty (`easy → medium → hard`) with JD-grounded prompts & targeted follow-up probing.
  - Timed 30-min voice/text sessions via browser-native **Web Speech API** (ASR auto-transcription + TTS auto-read), optional webcam presence acknowledgment (SHA-256 hash, zero biometric storage), fullscreen toggle, and **timestamped integrity event timeline** (`tab_switch`, `window_blur`, `paste`, `fullscreen_exit`).
  - **HireVue-aligned BARS L1–L4 Rubric** across 5 competencies with verbatim evidence quotes, Radar & trajectory infographic report, longitudinal readiness trend chart, cohort rankings/percentiles, interactive shortlist cutoff slider, department analytics, and CSV export.
  - **Verified Concurrency** (*in-process & FastAPI ASGI load tests with thread-safe mock store*): **120 simultaneous IRT sessions in `70.9 ms` (`p95 = 0.72 ms`)** and **105 simultaneous HTTP multi-turn API sessions with 0 errors**. *(Cloud Postgres pooler load under 100+ real external HTTP users remains untested on free tier.)*

### Data Source Licenses & Attribution
- **Remotive / Jobicy / Arbeitnow**: Real live jobs aggregated from official public APIs (linked directly to original listings; cached 6h, zero scraping).
- **LeetCode Public GraphQL**: Live public problem-solving stats fetched on demand with 6h caching; LinkedIn & Instagram use validated profile links or user-uploaded exports only (zero scraping).
- **O\*NET Database**: *Includes information from the O\*NET Database by the U.S. Department of Labor, Employment and Training Administration (USDOL/ETA). Used under the [CC BY 4.0 license](https://creativecommons.org/licenses/by/4.0/). O\*NET® is a trademark of USDOL/ETA. AllocIQ modified/summarized this subset; USDOL/ETA has not approved, endorsed, or tested these modifications.*
- **ESCO**: *This service uses the ESCO classification of the European Commission* (Commission Decision 2011/833/EU).
- **Adzuna India API (optional)**: Official API behind `ADZUNA_APP_ID`/`ADZUNA_APP_KEY` (free tier for academic/evaluation use; attribution required).
