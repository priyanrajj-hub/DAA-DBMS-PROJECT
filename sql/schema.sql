-- AllocIQ Normalized (3NF) Database Schema
-- Target: SQLite 3.35+ (designed to remain cleanly portable to PostgreSQL:
--   swap AUTOINCREMENT -> GENERATED ALWAYS AS IDENTITY, PRAGMA -> omitted,
--   and SQLite TRIGGER syntax -> PL/pgSQL BEFORE INSERT/UPDATE trigger function).

PRAGMA foreign_keys = ON;

CREATE TABLE student (
    student_id    INTEGER PRIMARY KEY,
    roll_no       TEXT    NOT NULL UNIQUE,
    name          TEXT    NOT NULL,
    branch        TEXT    NOT NULL,
    cgpa          REAL    NOT NULL CHECK (cgpa BETWEEN 0.0 AND 10.0),
    cgpa_imputed  INTEGER NOT NULL DEFAULT 0 CHECK (cgpa_imputed IN (0, 1)),
    backlogs      INTEGER NOT NULL DEFAULT 0 CHECK (backlogs >= 0),
    resume_text   TEXT
);

CREATE TABLE skill (
    skill_id   INTEGER PRIMARY KEY,
    skill_name TEXT NOT NULL UNIQUE
);

CREATE TABLE student_skill (
    student_id INTEGER NOT NULL REFERENCES student(student_id) ON DELETE CASCADE,
    skill_id   INTEGER NOT NULL REFERENCES skill(skill_id) ON DELETE CASCADE,
    PRIMARY KEY (student_id, skill_id)
);

-- "opening" = right-hand side of the bipartite graph:
--   PLACEMENT (company role), INTERNSHIP (intern slot), or PROJECT (faculty guide project).
CREATE TABLE opening (
    opening_id      INTEGER PRIMARY KEY,
    org_name        TEXT    NOT NULL,
    kind            TEXT    NOT NULL CHECK (kind IN ('PLACEMENT', 'INTERNSHIP', 'PROJECT')),
    title           TEXT,
    domain          TEXT,
    logo_url        TEXT,
    brand_color     TEXT,
    package_display TEXT,
    location        TEXT,
    capacity        INTEGER NOT NULL CHECK (capacity > 0),
    min_cgpa        REAL    NOT NULL DEFAULT 0.0 CHECK (min_cgpa BETWEEN 0.0 AND 10.0),
    max_backlogs    INTEGER NOT NULL DEFAULT 99 CHECK (max_backlogs >= 0),
    UNIQUE (org_name, kind)
);

CREATE TABLE opening_skill (
    opening_id INTEGER NOT NULL REFERENCES opening(opening_id) ON DELETE CASCADE,
    skill_id   INTEGER NOT NULL REFERENCES skill(skill_id) ON DELETE CASCADE,
    PRIMARY KEY (opening_id, skill_id)
);

CREATE TABLE opening_branch (
    opening_id INTEGER NOT NULL REFERENCES opening(opening_id) ON DELETE CASCADE,
    branch     TEXT    NOT NULL,
    PRIMARY KEY (opening_id, branch)
);

-- Student -> opening preference ranking (rank 1 = top preference).
CREATE TABLE preference (
    student_id INTEGER NOT NULL REFERENCES student(student_id) ON DELETE CASCADE,
    opening_id INTEGER NOT NULL REFERENCES opening(opening_id) ON DELETE CASCADE,
    rank       INTEGER NOT NULL CHECK (rank >= 1),
    PRIMARY KEY (student_id, opening_id)
);

-- Records every execution of an allocation algorithm on a category.
CREATE TABLE algo_run (
    run_id         INTEGER PRIMARY KEY AUTOINCREMENT,
    algorithm      TEXT    NOT NULL,
    kind           TEXT    NOT NULL CHECK (kind IN ('PLACEMENT', 'INTERNSHIP', 'PROJECT')),
    matched        INTEGER NOT NULL CHECK (matched >= 0),
    avg_rank       REAL,
    top_choice     INTEGER NOT NULL DEFAULT 0 CHECK (top_choice >= 0),
    blocking_pairs INTEGER NOT NULL DEFAULT 0 CHECK (blocking_pairs >= 0),
    runtime_ms     REAL,
    augmentations  INTEGER,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- At most one seat per (run, student); since a run belongs to one kind,
-- each student holds at most one seat per kind in any canonical algorithm snapshot.
CREATE TABLE allocation (
    run_id             INTEGER NOT NULL REFERENCES algo_run(run_id) ON DELETE CASCADE,
    student_id         INTEGER NOT NULL REFERENCES student(student_id) ON DELETE CASCADE,
    opening_id         INTEGER NOT NULL REFERENCES opening(opening_id) ON DELETE CASCADE,
    is_manual_override INTEGER NOT NULL DEFAULT 0 CHECK (is_manual_override IN (0, 1)),
    offer_status       TEXT    NOT NULL DEFAULT 'PENDING' CHECK (offer_status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'HOLD')),
    offer_updated_at   TEXT,
    PRIMARY KEY (run_id, student_id)
);

-- Active college / institution configuration so any college can customize & run drives.
CREATE TABLE IF NOT EXISTS institution_config (
    institution_id      INTEGER PRIMARY KEY CHECK (institution_id = 1),
    college_name        TEXT    NOT NULL DEFAULT 'Campus Career & Placement Cell',
    college_short       TEXT    NOT NULL DEFAULT 'AllocIQ Campus',
    coordinator_name    TEXT    NOT NULL DEFAULT 'Training & Placement Officer',
    coordinator_email   TEXT    NOT NULL DEFAULT 'placement@college.edu',
    academic_cycle      TEXT    NOT NULL DEFAULT '2026–27 Placement Cycle',
    gpa_scale           REAL    NOT NULL DEFAULT 10.0 CHECK (gpa_scale IN (4.0, 10.0, 100.0)),
    one_offer_policy    TEXT    NOT NULL DEFAULT 'PER_CATEGORY' CHECK (one_offer_policy IN ('PER_CATEGORY', 'SINGLE_BEST_OFFER')),
    admin_lock_enabled  INTEGER NOT NULL DEFAULT 0 CHECK (admin_lock_enabled IN (0, 1)),
    admin_pin_hash      TEXT,
    admin_hmac_secret   TEXT,
    updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

INSERT OR IGNORE INTO institution_config(institution_id) VALUES (1);

-- Tamper-evident administrative audit log tracking overrides, ETL loads, capacity changes, and locks.
CREATE TABLE IF NOT EXISTS audit_log (
    audit_id    INTEGER PRIMARY KEY AUTOINCREMENT,
    actor       TEXT    NOT NULL DEFAULT 'coordinator',
    action      TEXT    NOT NULL,
    entity_type TEXT    NOT NULL,
    entity_id   TEXT,
    detail_json TEXT    NOT NULL DEFAULT '{}',
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC, audit_id DESC);

-- Audit log of every repair performed by the ETL pipeline.
CREATE TABLE data_quality_log (
    log_id        INTEGER PRIMARY KEY AUTOINCREMENT,
    source        TEXT NOT NULL,
    issue         TEXT NOT NULL,
    detail        TEXT,
    raw_value     TEXT,
    cleaned_value TEXT
);

CREATE INDEX idx_pref_opening       ON preference(opening_id);
CREATE INDEX idx_alloc_opening      ON allocation(run_id, opening_id);
CREATE INDEX idx_student_branch     ON student(branch);
CREATE INDEX idx_opening_kind       ON opening(kind);
CREATE INDEX idx_algo_run_kind_alg  ON algo_run(kind, algorithm, run_id);
CREATE INDEX idx_dql_issue          ON data_quality_log(issue);

-- Vector database table storing chunked semantic embeddings inside SQLite (portable to pgvector).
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
);
CREATE INDEX IF NOT EXISTS idx_rag_namespace ON rag_chunks(namespace);

-- Trigger 1: Reject any INSERT into allocation that exceeds the target opening's capacity.
CREATE TRIGGER trg_capacity BEFORE INSERT ON allocation
BEGIN
    SELECT CASE
        WHEN (SELECT COUNT(*) FROM allocation
               WHERE run_id = NEW.run_id AND opening_id = NEW.opening_id)
             >= (SELECT capacity FROM opening WHERE opening_id = NEW.opening_id)
        THEN RAISE(ABORT, 'capacity exceeded for opening')
    END;
END;

-- Trigger 2: Reject any UPDATE moving an allocation into a full opening.
CREATE TRIGGER trg_capacity_update BEFORE UPDATE OF opening_id, run_id ON allocation
WHEN NEW.opening_id != OLD.opening_id OR NEW.run_id != OLD.run_id
BEGIN
    SELECT CASE
        WHEN (SELECT COUNT(*) FROM allocation
               WHERE run_id = NEW.run_id AND opening_id = NEW.opening_id)
             >= (SELECT capacity FROM opening WHERE opening_id = NEW.opening_id)
        THEN RAISE(ABORT, 'capacity exceeded for opening')
    END;
END;
