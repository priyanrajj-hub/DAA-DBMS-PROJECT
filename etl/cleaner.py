"""Pure parsing and normalization functions for messy student and opening data."""
import difflib
import re
from typing import Any

from core.config import BRANCHES, EXTRA_COLLEGE_BRANCHES, SKILLS

FIELD_ALIASES: dict[str, set[str]] = {
    "name": {"company", "companyname", "org", "organisation", "organization", "guide", "faculty", "orgname", "recruiter"},
    "kind": {"type", "category", "roletype", "kind"},
    "cap": {"openings", "seats", "vacancies", "capacity"},
    "min": {"mincgpa", "minimumcgpa", "cgpacutoff", "mincgpacutoff", "cutoff"},
    "br": {"branches", "eligiblebranches", "depts", "departments", "allowedbranches"},
    "sk": {"skillsneeded", "requiredskills", "skills"},
    "bl": {"backlogpolicy", "backlogsallowed", "arrears", "maxbacklogs"},
    "title": {"title", "role", "projecttitle", "jobtitle"},
}

STUDENT_COL_ALIASES: dict[str, set[str]] = {
    "roll": {"rollno", "rollnumber", "roll", "id", "regno", "registerno", "registernumber", "usn", "universityroll"},
    "name": {"studentname", "name", "fullname", "candidatename"},
    "branch": {"dept", "branch", "department", "stream", "program", "degree"},
    "cgpa": {"cgpapercent", "cgpa", "gpa", "score", "percentage", "aggregate", "cgpa10"},
    "backlogs": {"backlogs", "arrears", "activebacklogs", "arrearcount", "activearrears"},
    "resume": {"resume", "resumetext", "skills", "bio", "summary", "technicalskills", "keyskills", "skillsresume"},
    "pref_placement": {"prefplacement", "placementprefs", "placementpreferences", "preferredcompanies", "companypreferences"},
    "pref_internship": {"prefinternship", "internshipprefs", "internshippreferences"},
    "pref_project": {"prefproject", "projectprefs", "projectpreferences"},
}


def norm(s: Any) -> str:
    """Lowercase and strip all non-alphanumeric characters."""
    return re.sub(r"[^a-z0-9]", "", str(s).lower())


def first_number(text: Any) -> float | None:
    """Extract first integer/decimal (supporting comma decimals) from text."""
    m = re.search(r"\d+(?:[.,]\d+)?", str(text))
    return float(m.group().replace(",", ".")) if m else None


def parse_cgpa(text: Any) -> tuple[float | None, bool]:
    """Parse CGPA or percentage into (0..10 scale CGPA or None, was_percentage)."""
    val = first_number(text)
    if val is None:
        return None, False
    if val > 10.0:
        return round(min(val, 100.0) / 10.0, 2), True
    return round(val, 2), False


def parse_backlogs(text: Any) -> int:
    """Parse messy backlog strings ('none', 'NIL', '0', '2') into integer count."""
    t = str(text).strip().lower()
    if t in {"", "none", "nil", "no", "no backlogs", "-"}:
        return 0
    n = first_number(t)
    return int(n) if n is not None else 0


def parse_backlog_policy(text: Any) -> int:
    """Parse opening backlog policy ('no backlogs', 'up to 1', 'any') into max allowed count."""
    t = str(text).strip().lower()
    if any(word in t for word in ("any", "no restriction", "unlimited")):
        return 99
    if t in {"0", "nil", "none", "no"} or t.startswith("no "):
        return 0
    n = first_number(t)
    return int(n) if n is not None else 99


def parse_kind(text: Any) -> str:
    """Normalize opening category text into PLACEMENT, INTERNSHIP, or PROJECT."""
    t = str(text).lower()
    if "intern" in t:
        return "INTERNSHIP"
    if any(word in t for word in ("project", "capstone", "guide", "faculty")):
        return "PROJECT"
    return "PLACEMENT"


def normalize_branch(text: Any, allow_extra: bool = False) -> str | None:
    """Map messy branch string ('C.S.E', 'computer science & engg') to canonical code."""
    key = norm(text)
    if not key:
        return None
    for canon, aliases in BRANCHES.items():
        if key == norm(canon) or key in {norm(a) for a in aliases}:
            return canon
    for canon, aliases in BRANCHES.items():
        if any(len(norm(a)) >= 8 and norm(a) in key for a in aliases):
            return canon
    if allow_extra:
        for canon, aliases in EXTRA_COLLEGE_BRANCHES.items():
            if key == norm(canon) or key in {norm(a) for a in aliases}:
                return canon
            if any(len(norm(a)) >= 8 and norm(a) in key for a in aliases):
                return canon
        # Preserve unfamiliar college department codes safely when uploading custom college CSVs.
        cleaned_code = re.sub(r"[^A-Za-z0-9]", "", str(text)).upper()[:12]
        if cleaned_code and cleaned_code not in {"NA", "NONE", "NULL"}:
            return cleaned_code
    return None


def parse_branch_list(text: Any, allow_extra: bool = False) -> list[str]:
    """Parse delimited branch lists or 'all branches' into canonical branch codes."""
    if isinstance(text, list):
        raw_items = [str(x).strip() for x in text if str(x).strip()]
        if any("all" in item.lower() for item in raw_items):
            return list(BRANCHES.keys()) + (list(EXTRA_COLLEGE_BRANCHES.keys()) if allow_extra else [])
        out: list[str] = []
        for item in raw_items:
            # Try exact alias/branch match first so "Computer & Communication" never splits on "&".
            direct = normalize_branch(item, allow_extra=False)
            if direct:
                if direct not in out:
                    out.append(direct)
                continue
            for tok in re.split(r"[/,;|]", item):
                b = normalize_branch(tok, allow_extra=allow_extra)
                if b and b not in out:
                    out.append(b)
        return out

    joined = str(text or "")
    if "all" in joined.lower():
        if allow_extra:
            return list(BRANCHES.keys()) + list(EXTRA_COLLEGE_BRANCHES.keys())
        return list(BRANCHES.keys())
    out = []
    for tok in re.split(r"[/,;|]", joined):
        tok = tok.strip()
        if not tok:
            continue
        direct = normalize_branch(tok, allow_extra=False)
        if direct:
            if direct not in out:
                out.append(direct)
            continue
        for sub in tok.split("&"):
            b = normalize_branch(sub, allow_extra=allow_extra)
            if b and b not in out:
                out.append(b)
    return out


_SKILL_PATTERNS: list[tuple[str, str, re.Pattern[str]]] = [
    (
        canon,
        alias,
        re.compile(r"(?<![a-z0-9+])" + re.escape(alias) + r"(?![a-z0-9+])", re.IGNORECASE),
    )
    for canon, aliases in SKILLS.items()
    for alias in aliases
]


def extract_skills_with_matches(text: Any) -> list[tuple[str, str]]:
    """Extract canonical skills and the exact matched alias using boundary-safe regex."""
    s = str(text or "")
    found: list[tuple[str, str]] = []
    seen: set[str] = set()
    for canon, alias, pattern in _SKILL_PATTERNS:
        if canon not in seen:
            m = pattern.search(s)
            if m:
                seen.add(canon)
                found.append((canon, m.group(0)))
    return found


def extract_skills(text: Any) -> list[str]:
    """Extract canonical skills from free-text resumes or opening skill strings."""
    return [canon for canon, _ in extract_skills_with_matches(text)]


def split_prefs(text: Any) -> list[str]:
    """Split free-text preference chains ('GOOGLE then Zoho | tcs -> Wipro') into tokens."""
    tokens = re.split(r"\s*(?:->|→|>|,|;|\||\bthen\b)\s*", str(text or ""), flags=re.IGNORECASE)
    return [tok.strip() for tok in tokens if tok.strip() and tok.strip().lower() not in {"none", "n/a", "-"}]


def build_lookup(openings: list[dict[str, Any]]) -> dict[str, dict[str, tuple[int, str]]]:
    """Build lookup: kind -> {normalized name/alias -> (opening_id, canonical_org_name)}."""
    lk: dict[str, dict[str, tuple[int, str]]] = {}
    for o in openings:
        kind_map = lk.setdefault(o["kind"], {})
        for nm in [o["org_name"], *o.get("aka", [])]:
            k = norm(nm)
            if k:
                kind_map[k] = (o["opening_id"], o["org_name"])
    return lk


def resolve_name_detail(
    token: str,
    kind: str,
    lookup: dict[str, dict[str, Any]],
    cutoff: float = 0.75,
) -> tuple[int | None, bool, str | None]:
    """Resolve a possibly misspelled company/guide name; returns (opening_id, was_fuzzy, canonical_name)."""
    key = norm(token)
    if not key:
        return None, False, None
    table = lookup.get(kind, {})
    if key in table:
        entry = table[key]
        if isinstance(entry, tuple):
            return entry[0], False, entry[1]
        return entry, False, None
    matches = difflib.get_close_matches(key, list(table.keys()), n=1, cutoff=cutoff)
    if not matches:
        return None, False, None
    entry = table[matches[0]]
    if isinstance(entry, tuple):
        return entry[0], True, entry[1]
    return entry, True, None


def resolve_name(token: str, kind: str, lookup: dict[str, dict[str, Any]], cutoff: float = 0.75) -> int | None:
    """Resolve a possibly misspelled company/guide name to opening_id (or None)."""
    oid, _, _ = resolve_name_detail(token, kind, lookup, cutoff=cutoff)
    return oid


def map_student_row(raw_row: dict[str, Any]) -> dict[str, str]:
    """Normalize flexible CSV column headers onto canonical internal keys."""
    mapped = {
        "roll": "",
        "name": "",
        "branch": "",
        "cgpa": "",
        "backlogs": "",
        "resume": "",
        "pref_placement": "",
        "pref_internship": "",
        "pref_project": "",
    }
    for k, v in raw_row.items():
        nk = norm(k)
        for canon, aliases in STUDENT_COL_ALIASES.items():
            if nk in aliases:
                mapped[canon] = "" if v is None else str(v)
                break
    return mapped


def map_opening_record(raw_rec: dict[str, Any]) -> tuple[dict[str, Any], list[tuple[str, str, str]]]:
    """Normalize inconsistent JSON keys onto canonical opening fields and return key-mapping repairs."""
    mapped: dict[str, Any] = {}
    key_repairs: list[tuple[str, str, str]] = []
    canonical_preferred = {
        "name": "org_name",
        "kind": "kind",
        "cap": "capacity",
        "min": "min_cgpa",
        "br": "branches",
        "sk": "skills",
        "bl": "max_backlogs",
        "title": "title",
    }
    for k, v in raw_rec.items():
        nk = norm(k)
        for canon, aliases in FIELD_ALIASES.items():
            if nk in aliases:
                mapped[canon] = v
                if k != canonical_preferred[canon]:
                    key_repairs.append(("inconsistent_key_mapped", k, canonical_preferred[canon]))
                break
    return mapped, key_repairs
