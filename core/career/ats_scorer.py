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

    breakdown = {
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
    }

    improvement_plan = build_improvement_plan(
        total_score=total_score,
        breakdown=breakdown,
        format_checks=format_checks,
        bullets_count=len(bullets),
        strong_count=len(strong_hits),
        quant_count=len(quant_hits),
        weak_count=len(weak_hits),
        missing_skills=final_missing,
        jd_match=jd_match,
        matched_top_count=sum(1 for s in top_market if s in mine),
        total_top_count=len(top_market),
        words=words,
    )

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
        "breakdown": breakdown,
        "improvement_plan": improvement_plan,
        "bullet_rewrites": suggest_non_fabricating_rewrites(bullets),
        "job_skills": job_skills,
    }


def build_improvement_plan(
    *,
    total_score: int,
    breakdown: dict[str, dict[str, Any]],
    format_checks: list[dict[str, Any]],
    bullets_count: int,
    strong_count: int,
    quant_count: int,
    weak_count: int,
    missing_skills: list[str],
    jd_match: dict[str, Any] | None,
    matched_top_count: int,
    total_top_count: int,
    words: int,
) -> dict[str, Any]:
    """Compute prioritized, weight-grounded ATS improvement areas and realistic projected score."""
    w_fmt = float(breakdown["format"]["weight"])
    w_kw = float(breakdown["keywords"]["weight"])
    w_imp = float(breakdown["impact"]["weight"])
    w_role = float(breakdown["role_match"]["weight"])

    items: list[dict[str, Any]] = []
    # Track remaining headroom per component so projected score never exceeds 100 per bucket.
    headroom = {
        "format": max(0.0, (100 - float(breakdown["format"]["score"])) * w_fmt),
        "keywords": max(0.0, (100 - float(breakdown["keywords"]["score"])) * w_kw),
        "impact": max(0.0, (100 - float(breakdown["impact"]["score"])) * w_imp),
        "role_match": max(0.0, (100 - float(breakdown["role_match"]["score"] or 0)) * w_role) if w_role > 0 else 0.0,
    }

    per_check_gain = max(1, round(w_fmt * (100.0 / max(len(format_checks), 1))))
    high_format_labels = {"Email address", "Projects or experience", "Skills section", "Measurable results"}
    for idx, c in enumerate(format_checks):
        if c["passed"]:
            continue
        label = str(c["label"])
        priority = "high" if label in high_format_labels else "medium"
        template = ""
        if label == "Measurable results":
            template = "Reduced [metric] by [X%] / processed [N] records using [your tool]."
        elif label == "Projects or experience":
            template = "PROJECTS\n- Built [project] with [stack]; achieved [real result]."
        elif label == "GitHub, LinkedIn or portfolio":
            template = "github.com/yourhandle | linkedin.com/in/yourhandle | yoursite.dev"
        elif label == "Length 250–900 words":
            template = "Trim filler bullets to 1 line each." if words > 900 else "Add 2–3 technical project bullets detailing stack and verified outcomes."
        items.append({
            "id": f"fmt-{idx}",
            "category": "format",
            "priority": priority,
            "title": f"Fix format check: {label}",
            "evidence": str(c.get("evidence") or "Missing"),
            "action": str(c.get("fix") or ""),
            "template": template,
            "estimated_gain": per_check_gain,
        })

    # Keywords & Role Match improvements
    if jd_match is not None:
        miss_skills = list(jd_match.get("missing_skills") or [])
        miss_terms = list(jd_match.get("missing_terms") or [])
        total_jd_skills = max(int(jd_match.get("jd_skill_count") or 0), 1)
        if miss_skills:
            sample = miss_skills[:5]
            role_gain = round(w_role * (len(sample) / total_jd_skills) * 100)
            kw_gain = round(w_kw * min(35, len(sample) * 7))
            items.append({
                "id": "role-jd-skills",
                "category": "role_match",
                "priority": "high",
                "title": f"Add missing JD skills you genuinely know ({len(miss_skills)} missing)",
                "evidence": f"Missing: {', '.join(miss_skills[:8])}",
                "action": "Include skills you have real project experience with inside Skills and project bullets. Do not list unlearned tools — add them to your Roadmap instead.",
                "template": f"Skills: {', '.join(sample)}",
                "estimated_gain": max(2, role_gain + kw_gain),
            })
        elif miss_terms:
            items.append({
                "id": "kw-jd-terms",
                "category": "keywords",
                "priority": "medium",
                "title": "Mirror key domain phrasing from the JD",
                "evidence": f"Missing JD terms: {', '.join(miss_terms[:6])}",
                "action": "Use the exact domain terminology from the posting where it accurately describes your work.",
                "template": "",
                "estimated_gain": max(2, round(headroom["keywords"] * 0.5)),
            })
    elif missing_skills and total_top_count > 0:
        sample = missing_skills[:5]
        est_kw = round(w_kw * (len(sample) / total_top_count) * 100)
        est_role = round(w_role * (len(sample) / total_top_count) * 75)
        items.append({
            "id": "role-market-skills",
            "category": "role_match",
            "priority": "high" if matched_top_count < total_top_count * 0.5 else "medium",
            "title": f"Close top market skill gaps ({len(missing_skills)} missing)",
            "evidence": f"High-demand gaps: {', '.join(missing_skills[:6])}",
            "action": "Build a small project or complete coursework covering the top 2–3 gaps, then sync them to your Profile and Skills section.",
            "template": f"Target learning queue: {', '.join(sample[:3])}",
            "estimated_gain": max(2, est_kw + est_role),
        })

    # Impact improvements (grounded in impact_raw formula)
    if bullets_count == 0:
        items.append({
            "id": "imp-bullets",
            "category": "impact",
            "priority": "high",
            "title": "Convert prose paragraphs into bullet points",
            "evidence": "0 bulleted lines detected",
            "action": "ATS scanners and HR recruiters skim 1–2 line bullets starting with action verbs.",
            "template": "- Built [feature] using [tech], improving [verified metric].",
            "estimated_gain": max(2, round(headroom["impact"] * 0.7)),
        })
    else:
        if weak_count > 0:
            rec_pts = min(25, weak_count * 8)
            items.append({
                "id": "imp-weak-verbs",
                "category": "impact",
                "priority": "high" if weak_count >= 2 else "medium",
                "title": f"Replace {weak_count} weak lead-in phrase(s)",
                "evidence": f"{weak_count} bullet(s) start with phrases like 'Responsible for' / 'Worked on' / 'Helped'",
                "action": "Start each bullet with a concrete verb (Built, Engineered, Automated, Reduced, Deployed).",
                "template": "Built [component] that [function] using [stack].",
                "estimated_gain": max(1, round(rec_pts * w_imp)),
            })
        strong_ratio = strong_count / max(bullets_count, 1)
        if strong_ratio < 0.6:
            delta = 50.0 * (1.0 - min(strong_ratio / 0.6, 1.0))
            items.append({
                "id": "imp-strong-verbs",
                "category": "impact",
                "priority": "medium",
                "title": "Lead more bullets with strong action verbs",
                "evidence": f"Only {strong_count}/{bullets_count} bullets start with strong verbs (target ≥ 60%)",
                "action": "Move the technical verb to the very first word of each project/experience bullet.",
                "template": "Engineered / Optimized / Automated / Implemented …",
                "estimated_gain": max(1, round(delta * w_imp)),
            })
        quant_ratio = quant_count / max(bullets_count, 1)
        if quant_ratio < 0.4:
            delta = 50.0 * (1.0 - min(quant_ratio / 0.4, 1.0))
            items.append({
                "id": "imp-metrics",
                "category": "impact",
                "priority": "high",
                "title": "Quantify outcomes in more bullets",
                "evidence": f"Only {quant_count}/{bullets_count} bullets include real metrics (target ≥ 40%)",
                "action": "Add only verified counts (tests written, API endpoints, users, latency ms, dataset rows, % speedup).",
                "template": "Achieved [X% faster / N tests / N users] on [scope].",
                "estimated_gain": max(1, round(delta * w_imp)),
            })

    rank = {"high": 0, "medium": 1, "low": 2}
    items.sort(key=lambda x: (rank.get(x["priority"], 2), -int(x["estimated_gain"])))

    # Realistic capped projection across all buckets
    max_total_headroom = round(sum(headroom.values()))
    raw_sum = sum(int(i["estimated_gain"]) for i in items)
    projected_gain = min(max_total_headroom, raw_sum)
    projected_score = min(100, total_score + projected_gain)

    return {
        "current_score": total_score,
        "projected_score": projected_score,
        "potential_gain": max(0, projected_score - total_score),
        "high_count": sum(1 for i in items if i["priority"] == "high"),
        "medium_count": sum(1 for i in items if i["priority"] == "medium"),
        "items": items[:12],
    }
