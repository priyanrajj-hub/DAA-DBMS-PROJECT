"""Unit and pipeline tests for messy data parsing, regex boundaries, fuzzy matching, and ETL logs."""
from pathlib import Path

from etl.cleaner import (
    build_lookup,
    extract_skills,
    normalize_branch,
    parse_backlog_policy,
    parse_backlogs,
    parse_branch_list,
    parse_cgpa,
    resolve_name,
    split_prefs,
)
from etl.generator import write_raw_dataset
from etl.online_adapter import adapt_kaggle_csv_to_students_csv
from etl.pipeline import preview_etl, run_etl


def test_parse_cgpa_variants():
    assert parse_cgpa("7.84") == (7.84, False)
    assert parse_cgpa("7,84") == (7.84, False)
    assert parse_cgpa("78.4%") == (7.84, True)
    assert parse_cgpa("78.4") == (7.84, True)
    assert parse_cgpa(">=7.5") == (7.5, False)
    assert parse_cgpa("7,5+") == (7.5, False)
    assert parse_cgpa("N/A") == (None, False)
    assert parse_cgpa("-") == (None, False)
    assert parse_cgpa("") == (None, False)


def test_normalize_branch_and_list():
    cases = [
        ("C.S.E", "CSE"),
        ("computer science & engg", "CSE"),
        ("Electrical ", "EEE"),
        ("i.t.", "IT"),
        ("Computer and Communication", "CCE"),
        ("mech engg", "MECH"),
        ("astrology", None),
    ]
    for raw, expected in cases:
        assert normalize_branch(raw) == expected

    assert len(parse_branch_list("all branches")) == 6
    assert parse_branch_list(["Computer & Communication", "Electronics & Communication", "Computer Science"], allow_extra=True) == ["CCE", "ECE", "CSE"]
    assert parse_branch_list("Computer & Communication / Electrical & Electronics", allow_extra=True) == ["CCE", "EEE"]
    assert parse_branch_list("C.S.E / i.t.; e.c.e") == ["CSE", "IT", "ECE"]


def test_extract_skills_word_boundaries_no_false_positives():
    assert extract_skills("Built UI with javascript and html/tailwind") == []
    skills = extract_skills("Core Java, cpp, postgres, and scikit-learn experience")
    assert set(["java", "c++", "sql", "machine learning"]).issubset(set(skills))
    py_skills = extract_skills("Using py and python3 scripts")
    assert py_skills == ["python"]


def test_preferences_and_fuzzy_company_matching():
    assert split_prefs("GOOGLE then Zoho | TCS -> Wipro; none") == ["GOOGLE", "Zoho", "TCS", "Wipro"]
    lk = build_lookup([
        {"opening_id": 1, "org_name": "Google", "kind": "PLACEMENT", "aka": ["google"]},
        {"opening_id": 2, "org_name": "Accenture", "kind": "PLACEMENT", "aka": ["accenture"]},
    ])
    assert resolve_name("Googel", "PLACEMENT", lk) == 1
    assert resolve_name("ACCNTURE", "PLACEMENT", lk) == 2
    assert resolve_name("Netflix", "PLACEMENT", lk) is None


def test_backlogs_and_policy_parsing():
    assert [parse_backlogs(x) for x in ("0", "none", "NIL", "2")] == [0, 0, 0, 2]
    assert [parse_backlog_policy(x) for x in ("no backlogs", "up to 1", "any", "nil")] == [0, 1, 99, 0]


def test_full_etl_deduplication_and_quality_logs(tmp_path: Path):
    raw_dir = tmp_path / "raw"
    db_path = tmp_path / "test.db"
    write_raw_dataset(raw_dir=raw_dir, n_students=150, seed=42)

    preview = preview_etl(raw_dir=raw_dir)
    assert preview["stats"]["raw_students"] == 158
    assert preview["stats"]["unique_students"] == 150
    assert preview["stats"]["duplicates_removed"] == 8
    assert preview["stats"]["cleaned_openings"] == 42

    conn, summary = run_etl(db_path=db_path, raw_dir=raw_dir)
    try:
        assert conn.execute("SELECT COUNT(*) FROM student").fetchone()[0] == 150
        assert conn.execute("SELECT COUNT(*) FROM opening").fetchone()[0] == 42
        assert summary["issue_counts"].get("duplicate_student") == 8
        assert summary["issue_counts"].get("percent_converted_to_cgpa", 0) > 0
        assert summary["issue_counts"].get("missing_cgpa_imputed_branch_median", 0) > 0
        assert conn.execute("SELECT COUNT(*) FROM data_quality_log").fetchone()[0] > 50
        google_row = conn.execute(
            "SELECT domain, logo_url, package_display FROM opening WHERE org_name = 'Google' AND kind = 'PLACEMENT'"
        ).fetchone()
        assert google_row["domain"] == "google.com"
        assert "google.com" in google_row["logo_url"]
        assert "LPA" in google_row["package_display"]
    finally:
        conn.close()


def test_online_kaggle_csv_adapter():
    sample_kaggle = (
        "sl_no,gender,ssc_p,ssc_b,hsc_p,hsc_b,hsc_s,degree_p,degree_t,workex,etest_p,specialisation,mba_p,status,salary\n"
        "1,M,67.00,Others,91.00,Others,Commerce,78.50,Sci&Tech,Yes,85,Mkt&HR,68.8,Placed,270000\n"
        "2,F,79.33,Central,78.33,Others,Science,72.40,Comm&Mgmt,No,76.5,Mkt&Fin,66.28,Placed,200000\n"
    )
    adapted = adapt_kaggle_csv_to_students_csv(sample_kaggle)
    assert "ONL25001" in adapted
    assert "78.5%" in adapted or "78.5" in adapted
    assert "Pref_Placement" in adapted
