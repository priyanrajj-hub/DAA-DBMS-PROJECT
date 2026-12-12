"""End-to-end ETL pipeline: clean raw CSV/JSON, preview diffs, log repairs, and load 3NF SQLite DB."""
import csv
import io
import json
import sqlite3
import statistics
from pathlib import Path
from typing import Any

from core.config import BRANCHES, BUNDLED_RAW_DIR, DB_PATH, RAW_DIR, SKILLS, SQL_DIR
from core.org_metadata import get_org_meta
from etl.cleaner import (
    build_lookup,
    extract_skills_with_matches,
    first_number,
    map_opening_record,
    map_student_row,
    norm,
    normalize_branch,
    parse_backlog_policy,
    parse_backlogs,
    parse_branch_list,
    parse_cgpa,
    parse_kind,
    resolve_name_detail,
    split_prefs,
)


def _row_richness(mapped: dict[str, str]) -> tuple[int, int, int]:
    """Score completeness when choosing which duplicate student row to keep."""
    cg, _ = parse_cgpa(mapped["cgpa"])
    prefs_len = len(split_prefs(mapped["pref_placement"])) + len(split_prefs(mapped["pref_internship"]))
    return (len(mapped["resume"].strip()), 1 if cg is not None else 0, prefs_len)


def _clean_payload(
    student_rows: list[dict[str, Any]],
    openings_raw: list[dict[str, Any]],
) -> dict[str, Any]:
    """Run all cleaning/repair logic in memory and return structured cleaned records, preview diffs, and logs."""
    logs: list[dict[str, str]] = []

    def add_log(source: str, issue: str, detail: str, raw_val: str = "", clean_val: str = "") -> None:
        logs.append({
            "source": source,
            "issue": issue,
            "detail": detail,
            "raw_value": raw_val,
            "cleaned_value": clean_val,
        })

    # ---- Clean openings ----
    cleaned_openings: list[dict[str, Any]] = []
    openings_preview: list[dict[str, Any]] = []

    for idx, rec in enumerate(openings_raw):
        f, key_repairs = map_opening_record(rec)
        if "name" not in f or not str(f["name"]).strip():
            add_log("openings_raw.json", "missing_opening_name", f"index={idx}", str(rec), "")
            continue

        row_repairs: list[dict[str, str]] = []
        for issue, raw_k, clean_k in key_repairs:
            add_log("openings_raw.json", issue, f"row {idx}: {raw_k} -> {clean_k}", raw_k, clean_k)
            row_repairs.append({"issue": issue, "raw": raw_k, "cleaned": clean_k})

        name = str(f["name"]).strip()
        raw_kind = str(f.get("kind", "PLACEMENT"))
        kind = parse_kind(raw_kind)
        if raw_kind != kind:
            add_log("openings_raw.json", "kind_normalized", f"{name}: {raw_kind!r} -> {kind}", raw_kind, kind)
            row_repairs.append({"issue": "kind_normalized", "raw": raw_kind, "cleaned": kind})

        raw_cap = str(f.get("cap", 1))
        cap_num = first_number(raw_cap)
        cap = max(1, int(cap_num)) if cap_num is not None else 1
        if not raw_cap.isdigit():
            add_log("openings_raw.json", "capacity_text_parsed", f"{name}: {raw_cap!r} -> {cap}", raw_cap, str(cap))
            row_repairs.append({"issue": "capacity_text_parsed", "raw": raw_cap, "cleaned": str(cap)})

        raw_min = str(f.get("min", "0"))
        min_cgpa, min_pct = parse_cgpa(raw_min)
        min_cgpa = min_cgpa or 0.0
        if "," in raw_min or any(ch in raw_min for ch in (">", "=", "+")) or min_pct:
            add_log(
                "openings_raw.json",
                "cutoff_text_parsed",
                f"{name}: {raw_min!r} -> {min_cgpa}",
                raw_min,
                str(min_cgpa),
            )
            row_repairs.append({"issue": "cutoff_text_parsed", "raw": raw_min, "cleaned": str(min_cgpa)})

        raw_br = f.get("br", "all")
        branches = parse_branch_list(raw_br, allow_extra=True)
        if not branches:
            branches = list(BRANCHES.keys())
        raw_bl = str(f.get("bl", "any"))
        max_bl = parse_backlog_policy(raw_bl)

        raw_sk = f.get("sk", "")
        sk_matches = extract_skills_with_matches(", ".join(raw_sk) if isinstance(raw_sk, list) else raw_sk)
        skills = [canon for canon, _ in sk_matches]
        for canon, matched_tok in sk_matches:
            if matched_tok.lower() != canon:
                add_log(
                    "openings_raw.json",
                    "skill_alias_mapped",
                    f"{name}: {matched_tok!r} -> {canon}",
                    matched_tok,
                    canon,
                )

        aka = list(rec.get("aka", []))
        if kind == "PROJECT":
            aka.append(name.replace("Prof ", "").replace("Prof. ", ""))

        raw_title = str(f["title"]).strip() if f.get("title") else None
        meta = get_org_meta(name, kind, raw_title)
        cleaned_rec = {
            "opening_id": len(cleaned_openings) + 1,
            "org_name": name,
            "kind": kind,
            "title": raw_title or meta["title"],
            "domain": meta["domain"],
            "logo_url": meta["logo_url"],
            "brand_color": meta["brand_color"],
            "package_display": meta["package_display"],
            "location": meta["location"],
            "capacity": cap,
            "min_cgpa": min_cgpa,
            "max_backlogs": max_bl,
            "branches": branches,
            "skills": skills,
            "aka": aka,
        }
        cleaned_openings.append(cleaned_rec)
        openings_preview.append({
            "index": idx + 1,
            "raw": rec,
            "cleaned": cleaned_rec,
            "repairs": row_repairs,
        })

    lookup = build_lookup(cleaned_openings)

    # ---- Deduplicate students keeping richest row ----
    best_by_roll: dict[str, tuple[int, dict[str, str], dict[str, Any]]] = {}
    students_preview: list[dict[str, Any]] = []
    dropped_indices: set[int] = set()

    for idx, raw_r in enumerate(student_rows):
        mapped = map_student_row(raw_r)
        key = norm(mapped["roll"])
        if not key:
            add_log("students_raw.csv", "missing_roll_number", f"row={idx + 1}", str(raw_r), "")
            dropped_indices.add(idx)
            students_preview.append({
                "row_index": idx + 1,
                "status": "rejected_invalid",
                "raw": raw_r,
                "cleaned": None,
                "repairs": [{"issue": "missing_roll_number", "raw": mapped["roll"], "cleaned": "dropped"}],
            })
            continue

        if key in best_by_roll:
            prev_idx, prev_mapped, prev_raw = best_by_roll[key]
            if _row_richness(mapped) > _row_richness(prev_mapped):
                dropped_indices.add(prev_idx)
                add_log(
                    "students_raw.csv",
                    "duplicate_student",
                    f"{key.upper()}: kept richer row {idx + 1}, dropped row {prev_idx + 1}",
                    prev_mapped["roll"],
                    key.upper(),
                )
                best_by_roll[key] = (idx, mapped, raw_r)
            else:
                dropped_indices.add(idx)
                add_log(
                    "students_raw.csv",
                    "duplicate_student",
                    f"{key.upper()}: dropped weaker duplicate row {idx + 1}",
                    mapped["roll"],
                    key.upper(),
                )
        else:
            best_by_roll[key] = (idx, mapped, raw_r)

    # Mark dropped duplicate rows in preview
    for idx, raw_r in enumerate(student_rows):
        if idx in dropped_indices and any(norm(map_student_row(raw_r)["roll"]) == k for k in best_by_roll):
            mapped = map_student_row(raw_r)
            students_preview.append({
                "row_index": idx + 1,
                "status": "duplicate_dropped",
                "raw": raw_r,
                "cleaned": None,
                "repairs": [{"issue": "duplicate_student", "raw": mapped["roll"], "cleaned": "merged/dropped"}],
            })

    # ---- Parse branches & CGPA (first pass for per-branch median imputation) ----
    parsed_students: list[tuple[int, str, dict[str, str], dict[str, Any], str, float | None, list[dict[str, str]]]] = []
    for key, (idx, mapped, raw_r) in best_by_roll.items():
        row_repairs: list[dict[str, str]] = []
        raw_roll = mapped["roll"]
        clean_roll = key.upper()
        if raw_roll != clean_roll:
            add_log("students_raw.csv", "roll_no_normalized", f"{raw_roll!r} -> {clean_roll}", raw_roll, clean_roll)
            row_repairs.append({"issue": "roll_no_normalized", "raw": raw_roll, "cleaned": clean_roll})

        raw_branch = mapped["branch"]
        branch = normalize_branch(raw_branch, allow_extra=True)
        if branch is None:
            add_log("students_raw.csv", "unrecognised_branch", f"{clean_roll}: {raw_branch!r}", raw_branch, "rejected")
            students_preview.append({
                "row_index": idx + 1,
                "status": "rejected_invalid",
                "raw": raw_r,
                "cleaned": None,
                "repairs": [{"issue": "unrecognised_branch", "raw": raw_branch, "cleaned": "rejected"}],
            })
            continue
        if raw_branch != branch:
            issue_tag = "branch_normalized" if branch in BRANCHES else "custom_branch_mapped"
            add_log("students_raw.csv", issue_tag, f"{clean_roll}: {raw_branch!r} -> {branch}", raw_branch, branch)
            row_repairs.append({"issue": issue_tag, "raw": raw_branch, "cleaned": branch})

        raw_cgpa = mapped["cgpa"]
        cgpa_val, was_pct = parse_cgpa(raw_cgpa)
        if was_pct:
            add_log(
                "students_raw.csv",
                "percent_converted_to_cgpa",
                f"{clean_roll}: {raw_cgpa!r} -> {cgpa_val}",
                raw_cgpa,
                str(cgpa_val),
            )
            row_repairs.append({"issue": "percent_converted_to_cgpa", "raw": raw_cgpa, "cleaned": str(cgpa_val)})
        elif "," in raw_cgpa and cgpa_val is not None:
            add_log(
                "students_raw.csv",
                "comma_decimal_fixed",
                f"{clean_roll}: {raw_cgpa!r} -> {cgpa_val}",
                raw_cgpa,
                str(cgpa_val),
            )
            row_repairs.append({"issue": "comma_decimal_fixed", "raw": raw_cgpa, "cleaned": str(cgpa_val)})

        parsed_students.append((idx, key, mapped, raw_r, branch, cgpa_val, row_repairs))

    branch_medians: dict[str, float] = {}
    all_seen_branches = set(BRANCHES.keys()) | {br for _, _, _, _, br, _, _ in parsed_students}
    for b in all_seen_branches:
        vals = [cg for _, _, _, _, br, cg, _ in parsed_students if br == b and cg is not None]
        branch_medians[b] = round(statistics.median(vals), 2) if vals else 7.0

    # Ensure custom college departments discovered in student uploads are allowed on 'all branches' openings.
    extra_branches_present = sorted(all_seen_branches - set(BRANCHES.keys()))
    if extra_branches_present:
        for o in cleaned_openings:
            if set(BRANCHES.keys()).issubset(set(o["branches"])):
                for eb in extra_branches_present:
                    if eb not in o["branches"]:
                        o["branches"].append(eb)

    # ---- Finalize student records, skills, and fuzzy-matched preferences ----
    cleaned_students: list[dict[str, Any]] = []
    for sid_idx, (idx, key, mapped, raw_r, branch, cgpa_val, row_repairs) in enumerate(parsed_students, start=1):
        clean_roll = key.upper()
        imputed = cgpa_val is None
        if imputed:
            cgpa_val = branch_medians[branch]
            add_log(
                "students_raw.csv",
                "missing_cgpa_imputed_branch_median",
                f"{clean_roll} ({branch}) -> {cgpa_val}",
                mapped["cgpa"] or "empty",
                f"{cgpa_val} (median)",
            )
            row_repairs.append({
                "issue": "missing_cgpa_imputed_branch_median",
                "raw": mapped["cgpa"] or "empty",
                "cleaned": f"{cgpa_val} (imputed)",
            })

        raw_bl = mapped["backlogs"]
        backlogs = parse_backlogs(raw_bl)
        if not raw_bl.strip().isdigit():
            add_log("students_raw.csv", "backlog_text_parsed", f"{clean_roll}: {raw_bl!r} -> {backlogs}", raw_bl, str(backlogs))
            row_repairs.append({"issue": "backlog_text_parsed", "raw": raw_bl, "cleaned": str(backlogs)})

        sk_matches = extract_skills_with_matches(mapped["resume"])
        skills = [canon for canon, _ in sk_matches]
        for canon, matched_tok in sk_matches:
            if matched_tok.lower() != canon:
                add_log(
                    "students_raw.csv",
                    "skill_alias_mapped",
                    f"{clean_roll}: {matched_tok!r} -> {canon}",
                    matched_tok,
                    canon,
                )
                row_repairs.append({"issue": "skill_alias_mapped", "raw": matched_tok, "cleaned": canon})

        prefs: list[dict[str, Any]] = []
        pref_names: dict[str, list[str]] = {"PLACEMENT": [], "INTERNSHIP": [], "PROJECT": []}
        for col_key, kind in (
            ("pref_placement", "PLACEMENT"),
            ("pref_internship", "INTERNSHIP"),
            ("pref_project", "PROJECT"),
        ):
            seen_oids: set[int] = set()
            rank = 0
            for tok in split_prefs(mapped[col_key]):
                oid, was_fuzzy, canon_org = resolve_name_detail(tok, kind, lookup)
                if oid is None:
                    add_log(
                        "students_raw.csv",
                        "unresolved_preference",
                        f"{clean_roll} ({kind}): {tok!r}",
                        tok,
                        "unmatched",
                    )
                    row_repairs.append({"issue": "unresolved_preference", "raw": tok, "cleaned": "dropped"})
                elif oid not in seen_oids:
                    seen_oids.add(oid)
                    rank += 1
                    prefs.append({"opening_id": oid, "kind": kind, "rank": rank, "org_name": canon_org or tok})
                    pref_names[kind].append(canon_org or tok)
                    if was_fuzzy:
                        add_log(
                            "students_raw.csv",
                            "fuzzy_company_matched",
                            f"{clean_roll} ({kind}): {tok!r} -> {canon_org}",
                            tok,
                            canon_org or "",
                        )
                        row_repairs.append({"issue": "fuzzy_company_matched", "raw": tok, "cleaned": canon_org or ""})

        cleaned_student = {
            "student_id": sid_idx,
            "roll_no": clean_roll,
            "name": mapped["name"].strip().title() or f"Student {clean_roll}",
            "branch": branch,
            "cgpa": cgpa_val,
            "cgpa_imputed": int(imputed),
            "backlogs": backlogs,
            "resume_text": mapped["resume"],
            "skills": skills,
            "preferences": prefs,
            "pref_names": pref_names,
        }
        cleaned_students.append(cleaned_student)
        students_preview.append({
            "row_index": idx + 1,
            "status": "kept",
            "raw": raw_r,
            "cleaned": cleaned_student,
            "repairs": row_repairs,
        })

    students_preview.sort(key=lambda item: item["row_index"])

    issue_counts: dict[str, int] = {}
    for entry in logs:
        issue_counts[entry["issue"]] = issue_counts.get(entry["issue"], 0) + 1

    return {
        "openings": cleaned_openings,
        "students": cleaned_students,
        "logs": logs,
        "issue_counts": dict(sorted(issue_counts.items(), key=lambda x: -x[1])),
        "students_preview": students_preview,
        "openings_preview": openings_preview,
        "stats": {
            "raw_students": len(student_rows),
            "unique_students": len(cleaned_students),
            "duplicates_removed": len(dropped_indices),
            "raw_openings": len(openings_raw),
            "cleaned_openings": len(cleaned_openings),
            "total_seats": sum(o["capacity"] for o in cleaned_openings),
            "repairs_count": len(logs),
        },
    }


def load_raw_inputs(
    raw_dir: Path = RAW_DIR,
    students_csv_text: str | None = None,
    openings_json_data: list[dict[str, Any]] | str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Load raw student CSV rows and raw opening JSON objects from explicit payloads or disk."""
    if students_csv_text is not None:
        student_rows = list(csv.DictReader(io.StringIO(students_csv_text)))
    else:
        s_path = raw_dir / "students_raw.csv"
        if not s_path.exists() and (BUNDLED_RAW_DIR / "students_raw.csv").exists():
            s_path = BUNDLED_RAW_DIR / "students_raw.csv"
        with s_path.open(encoding="utf-8", newline="") as fh:
            student_rows = list(csv.DictReader(fh))

    if openings_json_data is not None:
        if isinstance(openings_json_data, str):
            openings_raw = json.loads(openings_json_data)
        else:
            openings_raw = openings_json_data
    else:
        o_path = raw_dir / "openings_raw.json"
        if not o_path.exists() and (BUNDLED_RAW_DIR / "openings_raw.json").exists():
            o_path = BUNDLED_RAW_DIR / "openings_raw.json"
        with o_path.open(encoding="utf-8") as fh:
            openings_raw = json.load(fh)

    return student_rows, openings_raw


def preview_etl(
    raw_dir: Path = RAW_DIR,
    students_csv_text: str | None = None,
    openings_json_data: list[dict[str, Any]] | str | None = None,
) -> dict[str, Any]:
    """Preview the side-by-side raw vs cleaned transformation without modifying the database."""
    student_rows, openings_raw = load_raw_inputs(raw_dir, students_csv_text, openings_json_data)
    result = _clean_payload(student_rows, openings_raw)
    return {
        "stats": result["stats"],
        "issue_counts": result["issue_counts"],
        "students_preview": result["students_preview"],
        "openings_preview": result["openings_preview"],
        "sample_logs": result["logs"][:100],
    }


def run_etl(
    db_path: Path | str = DB_PATH,
    raw_dir: Path = RAW_DIR,
    students_csv_text: str | None = None,
    openings_json_data: list[dict[str, Any]] | str | None = None,
    persist_uploaded_raw: bool = False,
) -> tuple[sqlite3.Connection, dict[str, Any]]:
    """Run full ETL pipeline: recreate 3NF schema + views, load cleaned data and quality logs."""
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    if persist_uploaded_raw:
        raw_dir.mkdir(parents=True, exist_ok=True)
        if students_csv_text is not None:
            (raw_dir / "students_raw.csv").write_text(students_csv_text, encoding="utf-8")
        if openings_json_data is not None:
            raw_json_str = (
                openings_json_data
                if isinstance(openings_json_data, str)
                else json.dumps(openings_json_data, indent=2, ensure_ascii=False)
            )
            (raw_dir / "openings_raw.json").write_text(raw_json_str, encoding="utf-8")

    student_rows, openings_raw = load_raw_inputs(raw_dir, students_csv_text, openings_json_data)
    cleaned = _clean_payload(student_rows, openings_raw)

    saved_inst_row: dict[str, Any] | None = None
    saved_audits: list[tuple[Any, ...]] = []
    if db_path.exists():
        try:
            old_conn = sqlite3.connect(str(db_path))
            old_conn.row_factory = sqlite3.Row
            row = old_conn.execute(
                "SELECT college_name, college_short, coordinator_name, coordinator_email, "
                "academic_cycle, gpa_scale, one_offer_policy, admin_lock_enabled, admin_pin_hash, admin_hmac_secret "
                "FROM institution_config WHERE institution_id = 1"
            ).fetchone()
            if row:
                saved_inst_row = dict(row)
            saved_audits = [
                (r["actor"], r["action"], r["entity_type"], r["entity_id"], r["detail_json"], r["created_at"])
                for r in old_conn.execute(
                    "SELECT actor, action, entity_type, entity_id, detail_json, created_at FROM audit_log ORDER BY audit_id"
                ).fetchall()
            ]
            old_conn.close()
        except sqlite3.Error:
            saved_inst_row = None
            saved_audits = []
        db_path.unlink()

    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    for script_name in ("schema.sql", "views.sql"):
        sql_text = (SQL_DIR / script_name).read_text(encoding="utf-8")
        conn.executescript(sql_text)

    if saved_inst_row is not None:
        conn.execute(
            """
            UPDATE institution_config
               SET college_name = ?, college_short = ?, coordinator_name = ?, coordinator_email = ?,
                   academic_cycle = ?, gpa_scale = ?, one_offer_policy = ?,
                   admin_lock_enabled = ?, admin_pin_hash = ?, admin_hmac_secret = ?,
                   updated_at = datetime('now')
             WHERE institution_id = 1
            """,
            (
                saved_inst_row["college_name"],
                saved_inst_row["college_short"],
                saved_inst_row["coordinator_name"],
                saved_inst_row["coordinator_email"],
                saved_inst_row["academic_cycle"],
                saved_inst_row["gpa_scale"],
                saved_inst_row["one_offer_policy"],
                saved_inst_row.get("admin_lock_enabled", 0),
                saved_inst_row.get("admin_pin_hash"),
                saved_inst_row.get("admin_hmac_secret"),
            ),
        )
    if saved_audits:
        conn.executemany(
            "INSERT INTO audit_log(actor, action, entity_type, entity_id, detail_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            saved_audits,
        )

    skill_id_map: dict[str, int] = {}
    for s in SKILLS:
        cur = conn.execute("INSERT INTO skill(skill_name) VALUES (?)", (s,))
        skill_id_map[s] = int(cur.lastrowid)

    oid_map: dict[int, int] = {}
    for o in cleaned["openings"]:
        cur = conn.execute(
            """
            INSERT INTO opening(
                org_name, kind, title, domain, logo_url, brand_color, package_display, location,
                capacity, min_cgpa, max_backlogs
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                o["org_name"],
                o["kind"],
                o["title"],
                o["domain"],
                o["logo_url"],
                o["brand_color"],
                o["package_display"],
                o["location"],
                o["capacity"],
                o["min_cgpa"],
                o["max_backlogs"],
            ),
        )
        real_oid = int(cur.lastrowid)
        oid_map[o["opening_id"]] = real_oid
        conn.executemany(
            "INSERT INTO opening_branch(opening_id, branch) VALUES (?, ?)",
            [(real_oid, b) for b in o["branches"]],
        )
        conn.executemany(
            "INSERT INTO opening_skill(opening_id, skill_id) VALUES (?, ?)",
            [(real_oid, skill_id_map[s]) for s in o["skills"] if s in skill_id_map],
        )

    for st in cleaned["students"]:
        cur = conn.execute(
            "INSERT INTO student(roll_no, name, branch, cgpa, cgpa_imputed, backlogs, resume_text) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (
                st["roll_no"],
                st["name"],
                st["branch"],
                st["cgpa"],
                st["cgpa_imputed"],
                st["backlogs"],
                st["resume_text"],
            ),
        )
        sid = int(cur.lastrowid)
        conn.executemany(
            "INSERT INTO student_skill(student_id, skill_id) VALUES (?, ?)",
            [(sid, skill_id_map[s]) for s in st["skills"] if s in skill_id_map],
        )
        conn.executemany(
            "INSERT INTO preference(student_id, opening_id, rank) VALUES (?, ?, ?)",
            [(sid, oid_map[p["opening_id"]], p["rank"]) for p in st["preferences"]],
        )

    conn.executemany(
        "INSERT INTO data_quality_log(source, issue, detail, raw_value, cleaned_value) VALUES (?, ?, ?, ?, ?)",
        [
            (entry["source"], entry["issue"], entry["detail"], entry["raw_value"], entry["cleaned_value"])
            for entry in cleaned["logs"]
        ],
    )
    conn.commit()
    return conn, {
        "stats": cleaned["stats"],
        "issue_counts": cleaned["issue_counts"],
    }
