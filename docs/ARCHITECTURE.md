# AllocIQ — Architecture & Database Design

## 1. System Architecture

```mermaid
flowchart LR
    RAW["Raw Messy Inputs<br/>students_raw.csv + openings_raw.json"] --> ETL["ETL Pipeline (etl/)<br/>Regex + difflib + Median Imputation"]
    ETL --> LOG["data_quality_log<br/>(Audit Trail)"]
    ETL --> DB["SQLite 3NF DB<br/>(data/placement.db)"]
    DB --> VIEWS["SQL Views<br/>(v_candidate_edges, ...)"]
    VIEWS --> DAA["Pure Python Solvers (core/algorithms/)<br/>FlowNet: Greedy, FF, EK, Dinic, MCMF, GS"]
    DAA --> DB
    DB --> API["FastAPI Backend (api/)"]
    API --> UI["React + Vite + TypeScript UI (frontend/)<br/>Dashboard · Matching Lab · SQL Console · Overrides"]
```

## 2. Entity-Relationship Diagram (3NF Schema)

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
    SKILL ||--o{ STUDENT_SKILL : "tagged on"
    OPENING ||--o{ OPENING_SKILL : "requires"
    SKILL ||--o{ OPENING_SKILL : "required by"
    OPENING ||--o{ OPENING_BRANCH : "allows"
    STUDENT ||--o{ PREFERENCE : "ranks"
    OPENING ||--o{ PREFERENCE : "ranked by"
    ALGO_RUN ||--o{ ALLOCATION : "produces"
    STUDENT ||--o{ ALLOCATION : "seated in"
    OPENING ||--o{ ALLOCATION : "fills"
```

## 3. PostgreSQL Portability Notes

The SQLite schema (`sql/schema.sql`) avoids SQLite-proprietary structures except three lightweight constructs:
1. `PRAGMA foreign_keys = ON;` -> Enabled by default in PostgreSQL.
2. `INTEGER PRIMARY KEY AUTOINCREMENT` on `algo_run` / `data_quality_log` -> Replace with `INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY`.
3. `CREATE TRIGGER trg_capacity BEFORE INSERT ON allocation ... RAISE(ABORT, ...)` -> Replace with a PL/pgSQL `BEFORE INSERT OR UPDATE` trigger function raising `ERRCODE = 'check_violation'`.

## 4. Career Platform Architecture (Supabase + FastAPI Serverless)

- **Dual-database separation**: All ephemeral DAA/DBMS matching and read-only SQL Console queries stay on SQLite (`data/placement.db`, or `/tmp/allociq_data/placement.db` on Vercel). All persistent user data, resumes, ATS history, roadmaps, job postings, applications, assessments, messages, interviews, notifications, rate-limit buckets, and external API caches live in Supabase Postgres + private Storage buckets.
- **Migrations**: Apply [`supabase/migrations/0001_auth_and_security.sql`](../supabase/migrations/0001_auth_and_security.sql) through [`0012_contact_phone.sql`](../supabase/migrations/0012_contact_phone.sql) in numeric order (or run [`supabase/schema.sql`](../supabase/schema.sql)). Verify RLS isolation with [`supabase/tests/rls_test.sql`](../supabase/tests/rls_test.sql).
  - `0008_enhancements.sql`: opt-in HR candidate snapshot & signed resume access.
  - `0009_harden_rpc_grants.sql`: revokes `EXECUTE` from `public, anon` on all `SECURITY DEFINER` helpers/RPCs.
  - `0010_rls_perf_and_fk_indexes.sql`: wraps `auth.uid()` in `(select auth.uid())`, consolidates duplicate permissive `SELECT` policies, and adds 14 FK covering indexes.
  - `0011_socials_and_assessments.sql`: adds opt-in social/coding fields (`instagram_url`, `leetcode_username`, `contact_email`, `leetcode_stats_json`), HR technical assessments with answer keys strictly hidden from students, and cheat-proof `submit_assessment` RPC.
  - `0012_contact_phone.sql`: adds optional opt-in `contact_phone` for 1-click HR `tel:` calling.
  - `0013_interview_repo_and_adaptive_ai.sql`: adds `trainer`/`coordinator`/`placement_officer` roles, `interview_experiences` (tsvector + GIN, anonymized `list_verified_experiences()` RPC hiding `author_id`), and `ai_interview_configs` / `ai_interview_sessions` / `ai_interview_turns` / `ai_interview_events` for Problems 14.008 & 14.009.
- **Live Candidate Scan & Compliance (`core/career/candidate_scan.py`)**: Zero scraping of LinkedIn or Instagram. Uses official public APIs (GitHub REST for repos & profiles, LeetCode GraphQL, PageSpeed Insights) + user-supplied LinkedIn "Save to PDF" exports + SSRF-safe URL guards (`core/career/portfolio_reviewer.py`).
- **Serverless constraints**: No background workers or server WebSockets; WebRTC signaling uses Supabase Realtime broadcast channels, and rate limits + external API caches are stored in Postgres.
