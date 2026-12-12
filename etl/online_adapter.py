"""Fetch and adapt real public placement datasets from online URLs (GitHub CSV/JSON)."""
import csv
import io
import json
import random
from typing import Any

import httpx

from core.config import BUNDLED_RAW_DIR
from core.security import MAX_CSV_UPLOAD_BYTES, validate_safe_external_url
from etl.generator import INTERNSHIP_ORGS, PLACEMENT_COMPANIES, PROJECT_GUIDES, generate_openings

KAGGLE_GITHUB_URL = (
    "https://raw.githubusercontent.com/gouravkhator/Student-Placement-Prediction/master/Placement_Data_Full_Class.csv"
)

ONLINE_PRESETS: list[dict[str, str]] = [
    {
        "id": "kaggle_github",
        "label": "Real Campus Placement Dataset (GitHub · 215 records)",
        "description": (
            "Fetches Placement_Data_Full_Class.csv live from GitHub and adapts real degree percentages, "
            "specialisations, work experience, and employability scores into the AllocIQ messy-input pipeline."
        ),
        "source_url": KAGGLE_GITHUB_URL,
    },
    {
        "id": "india_campus_2026",
        "label": "Indian Engineering Campus Benchmark (Seed 42 · 150 students, 42 real orgs)",
        "description": (
            "Restores the benchmark messy campus dataset enriched with real company logos, domains, "
            "SDE/Core/Research roles, and CTC/stipend packages."
        ),
        "source_url": "bundled://seed42",
    },
]

_FIRST_M = ["Aarav", "Vivaan", "Rohan", "Karthik", "Aditya", "Vikram", "Rahul", "Siddharth", "Arjun", "Manoj"]
_FIRST_F = ["Ananya", "Diya", "Meera", "Priya", "Sneha", "Kavya", "Divya", "Harini", "Riya", "Aishwarya"]
_LAST = ["Sharma", "Iyer", "Nair", "Reddy", "Kumar", "Menon", "Pillai", "Patel", "Krishnan", "Verma"]


def _http_get_text(url: str, timeout: int = 15, max_bytes: int = MAX_CSV_UPLOAD_BYTES) -> str:
    """Fetch remote CSV/JSON strictly over validated public HTTPS URLs with SSRF & size checks."""
    safe_url = validate_safe_external_url(url, allow_http=False)
    current_url = safe_url
    with httpx.Client(timeout=float(timeout), follow_redirects=False) as client:
        for _ in range(4):
            resp = client.get(current_url, headers={"User-Agent": "AllocIQ-ETL/1.0"})
            if resp.status_code in (301, 302, 303, 307, 308):
                loc = resp.headers.get("location", "")
                if not loc:
                    raise ValueError("Redirect missing Location header.")
                current_url = validate_safe_external_url(loc, allow_http=False)
                continue
            resp.raise_for_status()
            if len(resp.content) > max_bytes:
                raise ValueError(f"Remote dataset exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB).")
            return resp.content.decode("utf-8-sig")
    raise ValueError("Too many HTTP redirects while fetching external dataset.")


def adapt_kaggle_csv_to_students_csv(csv_text: str) -> str:
    """Adapt real Placement_Data_Full_Class.csv into messy AllocIQ student CSV format."""
    rows = list(csv.DictReader(io.StringIO(csv_text)))
    if not rows:
        raise ValueError("Fetched CSV file is empty.")

    rng = random.Random(2026)
    proj_names = [g for g, _ in PROJECT_GUIDES]
    out_rows: list[dict[str, str]] = []

    for idx, row in enumerate(rows, start=1):
        gender = (row.get("gender") or "M").strip().upper()
        first = rng.choice(_FIRST_F if gender == "F" else _FIRST_M)
        last = rng.choice(_LAST)
        deg_t = (row.get("degree_t") or "Sci&Tech").strip()
        spec = (row.get("specialisation") or "Mkt&Fin").strip()
        workex = (row.get("workex") or "No").strip().lower() == "yes"
        deg_pct = float(row.get("degree_p") or 65.0)
        etest_p = float(row.get("etest_p") or 65.0)

        if "Sci" in deg_t:
            branch_raw = rng.choice(["C.S.E", "CSE", "i.t.", "e.c.e", "Computer and Communication"])
            skills_pool = ["py", "java", "cpp", "postgres", "dsa", "ml", "react", "aws"]
        elif "Comm" in deg_t:
            branch_raw = rng.choice(["c c e", "e.e.e", "Information Technology", "CSE"])
            skills_pool = ["sql", "pandas", "power bi", "py", "cloud", "data analysis"]
        else:
            branch_raw = rng.choice(["mech engg", "Electrical ", "ECE"])
            skills_pool = ["python3", "arduino", "iot", "matlab", "cpp", "data analysis"]

        chosen_skills = rng.sample(skills_pool, k=min(4, len(skills_pool)))
        exp_note = "Prior internship workex; " if workex else ""
        resume = (
            f"{exp_note}Track {deg_t} ({spec}), employability test {etest_p:.1f}%. "
            f"Hands-on with {', '.join(chosen_skills)}."
        )

        # Preserve percentage representation so ETL logs real percent -> CGPA conversions
        cgpa_str = f"{deg_pct:.1f}%" if idx % 3 != 0 else f"{deg_pct:.1f}"
        backlogs_str = rng.choice(["0", "none", "NIL", "0", "1"])

        roll_prefix = "ONL"
        roll = f"{roll_prefix}25{idx:03d}" if idx % 4 else f"onl 25{idx:03d}"

        p_places = rng.sample(PLACEMENT_COMPANIES, k=rng.randint(4, 7))
        p_intern = rng.sample(INTERNSHIP_ORGS, k=rng.randint(3, 5))
        p_proj = rng.sample(proj_names, k=rng.randint(3, 4))

        sep = rng.choice([" > ", " | ", " then ", ", "])
        out_rows.append({
            "Roll No": roll,
            "Student Name": f"{first} {last}",
            "Dept": branch_raw,
            "CGPA/Percent": cgpa_str,
            "Backlogs": backlogs_str,
            "Resume": resume,
            "Pref_Placement": sep.join(p_places),
            "Pref_Internship": sep.join(p_intern),
            "Pref_Project": sep.join(p_proj),
        })

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=list(out_rows[0].keys()))
    writer.writeheader()
    writer.writerows(out_rows)
    return buf.getvalue()


def fetch_online_inputs(
    preset_id: str | None = None,
    students_url: str | None = None,
    openings_url: str | None = None,
) -> tuple[str | None, list[dict[str, Any]] | None, str]:
    """Fetch online dataset by preset or explicit URLs and return (students_csv, openings_json, label)."""
    if preset_id == "india_campus_2026":
        students_csv = (BUNDLED_RAW_DIR / "students_raw.csv").read_text(encoding="utf-8")
        openings_json = json.loads((BUNDLED_RAW_DIR / "openings_raw.json").read_text(encoding="utf-8"))
        return students_csv, openings_json, "Indian Engineering Campus Benchmark (150 students, 42 real orgs)"

    if preset_id == "kaggle_github":
        raw_csv = _http_get_text(KAGGLE_GITHUB_URL)
        adapted_csv = adapt_kaggle_csv_to_students_csv(raw_csv)
        openings_json = generate_openings(seed=42)
        return adapted_csv, openings_json, "Real Campus Recruitment Dataset from GitHub (215 students)"

    students_csv_out: str | None = None
    openings_json_out: list[dict[str, Any]] | None = None

    if students_url and students_url.strip():
        fetched_csv = _http_get_text(students_url.strip())
        header_line = fetched_csv.splitlines()[0].lower() if fetched_csv.splitlines() else ""
        if "degree_p" in header_line and "degree_t" in header_line:
            students_csv_out = adapt_kaggle_csv_to_students_csv(fetched_csv)
        else:
            students_csv_out = fetched_csv

    if openings_url and openings_url.strip():
        parsed = json.loads(_http_get_text(openings_url.strip()))
        if not isinstance(parsed, list):
            raise ValueError("Fetched openings JSON must be an array of opening objects.")
        openings_json_out = parsed

    if students_csv_out is None and openings_json_out is None:
        raise ValueError("Provide a preset_id or at least one valid CSV/JSON URL.")

    return students_csv_out, openings_json_out, "Custom Online URL Dataset"
