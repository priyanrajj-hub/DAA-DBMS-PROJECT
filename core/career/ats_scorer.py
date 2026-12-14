"""Explainable 4-component Resume ATS estimator (format, keywords, impact, role match).

Always marked as an estimate only — never claims to predict any employer's proprietary ATS.
Deterministic bullet rewrite templates NEVER invent facts, metrics, or tools.
"""
from __future__ import annotations

import re
from typing import Any

SKILLS: list[str] = [
    "python", "java", "c++", "c#", "javascript", "typescript", "react", "next.js", "vue", "angular",
    "node.js", "express", "sql", "postgresql", "mysql", "mongodb", "redis", "sqlite",
    "aws", "azure", "gcp", "docker", "kubernetes", "linux", "git", "github actions", "ci/cd",
    "rest", "graphql", "grpc", "microservices", "system design",
    "machine learning", "deep learning", "nlp", "computer vision", "pytorch", "tensorflow", "scikit-learn",
    "pandas", "numpy", "data analysis", "data visualization", "excel", "power bi", "tableau",
    "spark", "airflow", "kafka", "dbt", "snowflake", "terraform", "ansible",
    "go", "rust", "django", "fastapi", "flask", "spring boot",
    "html", "css", "tailwind", "figma", "accessibility",
    "testing", "pytest", "jest", "playwright", "security", "oauth",
    "embedded", "iot", "verilog", "vhdl", "matlab", "signal processing",
    "data structures", "algorithms", "dbms", "operating systems", "networking",
]

ALIASES: dict[str, str] = {
    "python3": "python",
    "py": "python",
    "cpp": "c++",
    "nodejs": "node.js",
    "nextjs": "next.js",
    "postgres": "postgresql",
    "golang": "go",
    "sklearn": "scikit-learn",
    "ml": "machine learning",
    "dl": "deep learning",
    "dsa": "data structures",
    "tailwindcss": "tailwind",
    "a11y": "accessibility",
    "k8s": "kubernetes",
    "gh actions": "github actions",
    "rest api": "rest",
    "restful": "rest",
}

_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.\w+")
_PHONE_RE = re.compile(r"\+?\d[\d\s()-]{8,}\d")
_METRIC_RE = re.compile(r"(\d+(?:\.\d+)?\s?%|\b\d+(?:\.\d+)?x\b|\b\d+\+|\$\d[\d,.]*|₹\d[\d,.]*|\b\d+\s*(?:ms|s|sec|users|requests|req/s|students|repos|tests|endpoints|records|rows|gb|mb|lpa)\b)", re.IGNORECASE)

_STRONG_VERBS = {
    "built", "engineered", "designed", "implemented", "architected", "developed", "automated",
    "reduced", "increased", "optimized", "improved", "launched", "deployed", "shipped",
    "migrated", "refactored", "led", "mentored", "analyzed", "trained", "evaluated", "secured",
    "created", "delivered", "integrated", "streamlined", "scaled", "resolved", "authored",
}
_WEAK_VERB_PATTERNS = [
    (re.compile(r"^\s*(?:[-•*]\s*)?(responsible for)\b", re.IGNORECASE), "Responsible for", "Led / Built / Owned"),
    (re.compile(r"^\s*(?:[-•*]\s*)?(worked on)\b", re.IGNORECASE), "Worked on", "Developed / Implemented"),
    (re.compile(r"^\s*(?:[-•*]\s*)?(helped(?: with| to)?)\b", re.IGNORECASE), "Helped", "Collaborated to / Contributed"),
    (re.compile(r"^\s*(?:[-•*]\s*)?(assisted(?: with| in)?)\b", re.IGNORECASE), "Assisted", "Supported / Executed"),
    (re.compile(r"^\s*(?:[-•*]\s*)?(did|made|handled)\b", re.IGNORECASE), "Generic verb", "Engineered / Automated / Delivered"),
]

_STOP_WORDS = {
    "and", "the", "for", "with", "that", "this", "from", "have", "will", "your", "our", "are",
    "you", "can", "all", "has", "not", "but", "was", "were", "who", "more", "than", "into",
    "able", "about", "role", "team", "work", "years", "year", "experience", "strong", "good",
    "using", "such", "also", "must", "plus", "including", "preferred", "required", "knowledge",
    "understanding", "skills", "skill", "ability", "working", "degree", "bachelor", "master",
}


def find_skills(text: str) -> set[str]:
    """Extract canonical skills using word-boundary regexes and false-positive guards."""
    raw_low = text.lower()
    t = raw_low
    for alias, name in ALIASES.items():
        t = re.sub(rf"(?<![\w+#]){re.escape(alias)}(?![\w+#])", name, t)
    found = {s for s in SKILLS if re.search(rf"(?<![\w+#]){re.escape(s)}(?![\w+#])", t)}
    # Guard "go" against the common English verb "go".
    if not re.search(r"\b(golang|go language|go,|\bgo\s*/\s*(?:rust|python|node|java))", raw_low):
        found.discard("go")
    return found


def extract_jd_keywords(jd_text: str, limit: int = 20) -> list[str]:
    """Extract skill terms + salient domain tokens from a pasted job description."""
    skills = sorted(find_skills(jd_text))
    words = re.findall(r"\b[a-z][a-z0-9+#.-]{2,24}\b", jd_text.lower())
    freq: dict[str, int] = {}
    for w in words:
        if w in _STOP_WORDS or w in skills or w.isdigit():
            continue
        freq[w] = freq.get(w, 0) + 1
    extra = [w for w, cnt in sorted(freq.items(), key=lambda kv: (-kv[1], kv[0])) if cnt >= 2]
    return (skills + extra)[:limit]


def _extract_bullets(text: str) -> list[str]:
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    bullets: list[str] = []
    for ln in lines:
        if re.match(r"^(?:[-•*●▪◦]|\d+[.)])\s+", ln):
            cleaned = re.sub(r"^(?:[-•*●▪◦]|\d+[.)])\s+", "", ln).strip()
            if len(cleaned) >= 18:
                bullets.append(cleaned)
    if len(bullets) >= 2:
        return bullets[:40]
    # Fallback: treat substantive sentence-like lines as bullets.
    return [ln for ln in lines if 28 <= len(ln) <= 240 and not ln.isupper()][:30]


def suggest_non_fabricating_rewrites(bullets: list[str]) -> list[dict[str, str]]:
    """Suggest safer action-verb rewrites WITHOUT inventing any numbers, facts, or tools."""
    suggestions: list[dict[str, str]] = []
    for b in bullets:
        if len(suggestions) >= 3:
            break
        for pat, label, better in _WEAK_VERB_PATTERNS:
            if pat.search(b):
                rest = pat.sub("", b, count=1).strip(" :-–—")
                has_metric = bool(_METRIC_RE.search(b))
                suggested_verb = better.split(" / ")[0]
                rewrite = f"{suggested_verb} {rest}"
                if not has_metric:
                    rewrite += ", achieving [real metric, e.g. X% faster / N users]"
                suggestions.append({
                    "original": b[:240],
                    "issue": f"Starts with weak phrase '{label}'" + ("" if has_metric else " and lacks a measurable outcome"),
                    "rewrite": rewrite[:300],
                    "source": "deterministic_template",
                    "note": "Placeholder brackets must be replaced with your own verified facts.",
                })
                break
        else:
            if not _METRIC_RE.search(b) and len(b.split()) >= 6:
                suggestions.append({
                    "original": b[:240],
                    "issue": "Clear task, but missing measurable scope or outcome",
                    "rewrite": f"{b.rstrip('.')}, resulting in [real outcome: e.g. X% reduction / N records processed].",
                    "source": "deterministic_template",
                    "note": "Do not add numbers unless you actually measured them.",
                })
    return suggestions


def score_resume_detailed(
    text: str,
    *,
    role: str,
    jobs: list[dict[str, Any]],
    job_description: str = "",
) -> dict[str, Any]:
    """Compute transparent 4-part ATS estimate with evidence behind every score."""
    low = text.lower()
    words = len(text.split())
    mine = find_skills(text)

    # 1. FORMAT (0-100, 8 checks with exact evidence)
    format_checks = [
        {"label": "Email address", "passed": bool(_EMAIL_RE.search(text)), "fix": "Add a professional email at the top.", "evidence": "Email pattern detected" if _EMAIL_RE.search(text) else "No email found"},
        {"label": "Phone number", "passed": bool(_PHONE_RE.search(text)), "fix": "Add a reachable phone number.", "evidence": "Phone pattern detected" if _PHONE_RE.search(text) else "No phone found"},
        {"label": "GitHub, LinkedIn or portfolio", "passed": bool(re.search(r"github|linkedin|portfolio", low)), "fix": "Link your code or portfolio.", "evidence": ", ".join(k for k in ("github", "linkedin", "portfolio") if k in low) or "None found"},
        {"label": "Education section", "passed": "education" in low, "fix": "Add an Education heading.", "evidence": "Heading/term present" if "education" in low else "Missing"},
        {"label": "Skills section", "passed": "skills" in low, "fix": "Add a Skills heading.", "evidence": "Heading/term present" if "skills" in low else "Missing"},
        {"label": "Projects or experience", "passed": bool(re.search(r"projects?|experience|internship", low)), "fix": "Show what you built.", "evidence": "Section present" if re.search(r"projects?|experience|internship", low) else "Missing"},
        {"label": "Measurable results", "passed": len(_METRIC_RE.findall(text)) >= 2, "fix": "Add real numbers: users, latency, accuracy, tests.", "evidence": f"{len(_METRIC_RE.findall(text))} metric-like token(s) found"},
        {"label": "Length 250–900 words", "passed": 250 <= words <= 900, "fix": f"Target 250–900 words (yours is {words}).", "evidence": f"{words} words"},
    ]
    format_score = round(100 * sum(1 for c in format_checks if c["passed"]) / len(format_checks))

    # 2. IMPACT (0-100: action verbs + quantified bullets - weak phrase penalty)
    bullets = _extract_bullets(text)
    strong_hits = [b for b in bullets if b.split()[0].lower().strip("•-*.,:;()") in _STRONG_VERBS]
    quant_hits = [b for b in bullets if _METRIC_RE.search(b)]
    weak_hits = [b for b in bullets if any(pat.search(b) for pat, _, _ in _WEAK_VERB_PATTERNS)]
    denom = max(len(bullets), 1)
    strong_ratio = len(strong_hits) / denom
    quant_ratio = len(quant_hits) / denom
    weak_penalty = min(25, len(weak_hits) * 8)
    impact_raw = (50 * min(strong_ratio / 0.6, 1.0)) + (50 * min(quant_ratio / 0.4, 1.0)) - weak_penalty
    if not bullets:
        impact_raw = min(40, len(_METRIC_RE.findall(text)) * 12)
    impact_score = max(0, min(100, round(impact_raw)))

    # 3. LIVE JOB DEMAND & 4. KEYWORDS + ROLE MATCH
    job_skills = [
        (j, find_skills(re.sub(r"<[^>]+>", " ", str(j.get("description") or ""))))
        for j in jobs
    ]
    demand = {s: sum(1 for _, sk in job_skills if s in sk) for s in SKILLS}
    top_market = sorted((s for s in SKILLS if demand[s]), key=lambda s: (-demand[s], s))[:12]
    missing_market = [s for s in top_market if s not in mine]

    jd_clean = (job_description or "").strip()[:10_000]
    jd_match: dict[str, Any] | None = None
    if jd_clean:
        jd_skills = sorted(find_skills(jd_clean))
        jd_terms = extract_jd_keywords(jd_clean, limit=18)
        matched_jd_skills = [s for s in jd_skills if s in mine]
        missing_jd_skills = [s for s in jd_skills if s not in mine]
        matched_terms = [t for t in jd_terms if re.search(rf"(?<![\w+#]){re.escape(t)}(?![\w+#])", low)]
        missing_terms = [t for t in jd_terms if t not in matched_terms]
        kw_score = round(100 * len(matched_terms) / len(jd_terms)) if jd_terms else 0
        role_score = round(100 * len(matched_jd_skills) / len(jd_skills)) if jd_skills else kw_score
        jd_match = {
            "matched_skills": matched_jd_skills,
            "missing_skills": missing_jd_skills,
            "matched_terms": matched_terms,
            "missing_terms": missing_terms,
            "jd_skill_count": len(jd_skills),
        }
        keywords_evidence = [f"Matched {len(matched_terms)}/{len(jd_terms)} JD keywords/skills"]
        if missing_terms[:6]:
            keywords_evidence.append(f"Missing JD terms: {', '.join(missing_terms[:6])}")
        role_evidence = [f"Matched {len(matched_jd_skills)}/{len(jd_skills)} required skills from pasted JD"]
        estimated_without_jd = False
        final_missing = missing_jd_skills or missing_market
    else:
        total_demand = sum(demand[s] for s in top_market)
        if total_demand > 0:
            role_score = round(100 * sum(demand[s] for s in top_market if s in mine) / total_demand)
            kw_score = round(100 * sum(1 for s in top_market if s in mine) / len(top_market))
            keywords_evidence = [
                f"Matched {sum(1 for s in top_market if s in mine)}/{len(top_market)} top skills across {len(jobs)} live postings"
            ]
            if missing_market[:6]:
                keywords_evidence.append(f"Missing high-demand skills: {', '.join(missing_market[:6])}")
            role_evidence = [f"Demand-weighted overlap vs {len(jobs)} postings for '{role}'"]
            estimated_without_jd = False
        else:
            role_score = None
            kw_score = min(100, round(100 * min(len(mine), 10) / 10))
            keywords_evidence = [f"Detected {len(mine)} technical skills (no JD or live postings available)"]
            role_evidence = ["No pasted JD or live postings available — role match excluded from weighted total"]
            estimated_without_jd = True
        final_missing = missing_market

    # Weighted total (reweights cleanly if role_score is unavailable)
    if role_score is not None:
        total_score = round(0.25 * format_score + 0.25 * kw_score + 0.20 * impact_score + 0.30 * role_score)
    else:
        total_score = round(0.36 * format_score + 0.36 * kw_score + 0.28 * impact_score)

    return {
        "total_score": total_score,
        "estimated_without_jd": estimated_without_jd,
        "checks": format_checks,
        "have": sorted(mine),
        "missing": final_missing,
        "gaps": [
            {"skill": s, "percent": round(100 * demand[s] / len(jobs)), "count": demand[s], "sample_size": len(jobs)}
            for s in missing_market
            if jobs
        ],
        "jd_match": jd_match,
        "breakdown": {
            "format": {
                "score": format_score,
                "weight": 0.25 if role_score is not None else 0.36,
                "evidence": [f"{sum(1 for c in format_checks if c['passed'])}/{len(format_checks)} ATS format checks passed"],
            },
            "keywords": {
                "score": kw_score,
                "weight": 0.25 if role_score is not None else 0.36,
                "evidence": keywords_evidence,
            },
            "impact": {
                "score": impact_score,
                "weight": 0.20 if role_score is not None else 0.28,
                "evidence": [
                    f"{len(strong_hits)}/{len(bullets)} bullets start with strong action verbs" if bullets else "No bulleted lines detected",
                    f"{len(quant_hits)}/{len(bullets)} bullets contain quantified metrics" if bullets else f"{len(_METRIC_RE.findall(text))} metric-like tokens in prose",
                    f"{len(weak_hits)} bullet(s) flagged for weak lead-in phrases",
                ],
            },
            "role_match": {
                "score": role_score,
                "weight": 0.30 if role_score is not None else 0.0,
                "evidence": role_evidence,
            },
        },
        "bullet_rewrites": suggest_non_fabricating_rewrites(bullets),
        "job_skills": job_skills,
    }
