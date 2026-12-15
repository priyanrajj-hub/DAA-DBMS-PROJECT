"""Phase 11: Contact phone normalizer, compliant LinkedIn PDF/text auditor, and HR multi-signal Live Candidate Scan.

STRICT COMPLIANCE:
- Zero scraping of linkedin.com or instagram.com.
- Uses official public APIs (GitHub REST, LeetCode GraphQL, PageSpeed Insights) + user-supplied exports only.
- All external URLs go through SSRF guards in portfolio_reviewer.py.
- Every score is explicitly labeled an estimate; a human makes every hiring decision.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

from core.career.ats_scorer import _METRIC_RE, _STRONG_VERBS, find_skills, score_resume_detailed
from core.career.leetcode import fetch_leetcode_stats
from core.career.portfolio_reviewer import review_github_profile, review_github_repo, review_portfolio_url

_PHONE_CLEAN_RE = re.compile(r"^\+?[0-9\s()-]{7,24}$")
_LINKEDIN_IN_RE = re.compile(r"^/in/([A-Za-z0-9%_-]{3,100})/?$")


def normalize_contact_phone(raw: str) -> str:
    """Validate optional opt-in contact phone (keeps digits and optional leading +)."""
    val = (raw or "").strip()
    if not val:
        return ""
    if not _PHONE_CLEAN_RE.match(val):
        raise ValueError("Enter a valid phone number (7–20 digits, optional leading +).")
    digits = re.sub(r"\D", "", val)
    if len(digits) < 7 or len(digits) > 15:
        raise ValueError("Phone number must contain between 7 and 15 digits.")
    return f"+{digits}" if val.startswith("+") else digits


def validate_linkedin_profile_url(raw_url: str) -> dict[str, Any]:
    """Validate LinkedIn URL format strictly WITHOUT scraping linkedin.com."""
    val = (raw_url or "").strip()
    if not val:
        return {
            "status": "not_linked",
            "url": "",
            "slug": "",
            "is_custom_slug": False,
            "note": "No LinkedIn URL linked by candidate.",
            "improvement_tips": ["Add your https://linkedin.com/in/your-name profile URL."],
        }
    parsed = urlparse(val)
    host = (parsed.hostname or "").lower()
    if parsed.scheme.lower() != "https" or host not in {"linkedin.com", "www.linkedin.com"}:
        return {
            "status": "invalid_url",
            "url": "",
            "slug": "",
            "is_custom_slug": False,
            "note": "LinkedIn URL must use https://linkedin.com/in/…",
            "improvement_tips": ["Fix the LinkedIn URL to start with https://www.linkedin.com/in/."],
        }
    match = _LINKEDIN_IN_RE.match(parsed.path)
    if not match:
        return {
            "status": "link_only",
            "url": val,
            "slug": "",
            "is_custom_slug": False,
            "note": "Valid LinkedIn domain, but not a standard /in/<handle> profile link. LinkedIn forbids automated scraping — click Open to verify manually.",
            "improvement_tips": ["Use your direct profile URL (https://www.linkedin.com/in/<name>)."],
        }
    slug = match.group(1)
    # Default LinkedIn slugs often end in a long random hex/numeric suffix like -a1b2c3d4
    has_random_suffix = bool(re.search(r"-[0-9a-f]{7,}$|-\d{6,}$", slug.lower()))
    tips: list[str] = []
    if has_random_suffix:
        tips.append("Customize your LinkedIn public URL to remove the random trailing ID (Settings → Edit public profile URL).")
    return {
        "status": "verified_format",
        "url": f"https://www.linkedin.com/in/{slug}",
        "slug": slug,
        "is_custom_slug": not has_random_suffix,
        "note": "Valid profile URL (zero scraping — LinkedIn prohibits automated fetching). Ask candidate for LinkedIn 'Save to PDF' export to audit full text.",
        "improvement_tips": tips,
    }


def audit_linkedin_export(
    text: str,
    *,
    role: str,
    linkedin_url: str = "",
    jobs: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Audit a student's official LinkedIn 'Save to PDF' export or pasted profile text (zero scraping)."""
    clean_text = (text or "").strip()
    low = clean_text.lower()
    words = len(clean_text.split())
    url_check = validate_linkedin_profile_url(linkedin_url)

    skills_found = sorted(find_skills(clean_text))
    metric_hits = len(_METRIC_RE.findall(clean_text))
    strong_verb_hits = sum(1 for v in _STRONG_VERBS if re.search(rf"\b{re.escape(v)}\b", low))

    has_summary = any(k in low for k in ("summary", "about", "profile"))
    has_exp = any(k in low for k in ("experience", "intern", "engineer", "developer", "project"))
    has_edu = "education" in low
    has_skills = "top skills" in low or "skills" in low
    has_contact = any(k in low for k in ("contact", "github", "portfolio", "@"))

    checks = [
        {"label": "Clean custom /in/ URL", "passed": url_check["status"] == "verified_format" and url_check["is_custom_slug"], "fix": "Customize your LinkedIn URL (remove random trailing numbers)."},
        {"label": "About / Summary section", "passed": has_summary and words >= 120, "fix": "Write a 3–5 line About summary stating target role, stack, and top projects."},
        {"label": "Experience or projects detail", "passed": has_exp, "fix": "Add internships or featured projects with stack and outcomes."},
        {"label": "Education section", "passed": has_edu, "fix": "Include degree, branch, college, and graduation year."},
        {"label": "Skills section (5+ skills)", "passed": has_skills and len(skills_found) >= 5, "fix": "Add role-relevant technical skills to Top Skills & Skills."},
        {"label": "Measurable impact (2+ metrics)", "passed": metric_hits >= 2, "fix": "Add verified numbers (users, latency, accuracy, test count)."},
        {"label": "Action verbs (3+)", "passed": strong_verb_hits >= 3, "fix": "Use strong verbs like Built, Engineered, Deployed, Automated."},
        {"label": "External links / contact", "passed": has_contact, "fix": "Link your GitHub, portfolio, or contact email."},
    ]
    score = round(100 * sum(1 for c in checks if c["passed"]) / len(checks))

    missing_market: list[str] = []
    if jobs:
        job_skill_sets = [find_skills(re.sub(r"<[^>]+>", " ", str(j.get("description") or ""))) for j in jobs]
        demand = {s: sum(1 for sk in job_skill_sets if s in sk) for s in set().union(*job_skill_sets)} if job_skill_sets else {}
        top = sorted(demand, key=lambda s: (-demand[s], s))[:10]
        missing_market = [s for s in top if s not in set(skills_found)]

    improvements = [
        {"priority": "high" if i < 2 else "medium", "title": c["label"], "action": c["fix"]}
        for i, c in enumerate(checks)
        if not c["passed"]
    ]
    if missing_market:
        improvements.append({
            "priority": "high",
            "title": f"Missing keywords for '{role}'",
            "action": f"Consider adding genuine experience with: {', '.join(missing_market[:6])}",
        })

    return {
        "score": score,
        "is_estimate": True,
        "source_mode": "official_pdf_or_text_export",
        "disclaimer": "Audited strictly from your uploaded PDF/text export — zero scraping of linkedin.com.",
        "url_check": url_check,
        "word_count": words,
        "skills_found": skills_found,
        "missing_keywords": missing_market[:8],
        "checks": checks,
        "improvement_areas": improvements,
    }


def run_live_candidate_scan(
    *,
    job: dict[str, Any],
    connected_accounts: dict[str, Any],
    resume_text: str,
    projects: list[dict[str, Any]],
) -> dict[str, Any]:
    """Run a live, compliant multi-signal scan for HR review (resume + GitHub + portfolio + LeetCode + LinkedIn)."""
    role_title = str(job.get("title") or "role")
    jd_text = str(job.get("description") or "")
    req_skills = [str(s) for s in (job.get("required_skills") or []) if str(s).strip()]
    full_jd = f"{jd_text}\nRequired skills: {', '.join(req_skills)}" if req_skills else jd_text

    # 1. Resume vs Job Posting ATS scan (in-memory only)
    resume_scan: dict[str, Any]
    if resume_text and len(resume_text.strip()) >= 50:
        scored = score_resume_detailed(resume_text, role=role_title, jobs=[], job_description=full_jd)
        resume_scan = {
            "status": "scanned",
            "score": scored["total_score"],
            "breakdown": scored["breakdown"],
            "matched_skills": (scored["jd_match"] or {}).get("matched_skills", scored["have"]),
            "missing_skills": (scored["jd_match"] or {}).get("missing_skills", scored["missing"]),
            "improvement_plan": scored["improvement_plan"],
            "bullet_rewrites": scored["bullet_rewrites"],
        }
    else:
        resume_scan = {
            "status": "unavailable",
            "score": None,
            "note": "No readable opted-in resume attached to this application.",
        }

    # 2. LinkedIn URL compliance check (zero scraping)
    linkedin_scan = validate_linkedin_profile_url(str(connected_accounts.get("linkedin_url") or ""))

    # 3. GitHub live scan (profile URL OR first project repo URL)
    github_url = str(connected_accounts.get("github_url") or "").strip()
    repo_fallback = next((str(p.get("repo_url") or "").strip() for p in projects if str(p.get("repo_url") or "").startswith("https://github.com/")), "")
    github_scan: dict[str, Any]
    if github_url:
        try:
            parts = [p for p in urlparse(github_url).path.split("/") if p]
            if len(parts) >= 2:
                res = review_github_repo(github_url)
                github_scan = {"status": "scanned_repo", **res}
            else:
                res = review_github_profile(github_url)
                github_scan = {"status": "scanned_profile", **res}
        except Exception as exc:
            github_scan = {"status": "error", "profile_url": github_url, "score": None, "error": str(exc)[:220]}
    elif repo_fallback:
        try:
            res = review_github_repo(repo_fallback)
            github_scan = {"status": "scanned_repo", **res}
        except Exception as exc:
            github_scan = {"status": "error", "profile_url": repo_fallback, "score": None, "error": str(exc)[:220]}
    else:
        github_scan = {"status": "not_linked", "score": None, "note": "No GitHub URL linked."}

    # 4. Portfolio live SSRF-safe scan
    portfolio_url = str(connected_accounts.get("portfolio_url") or "").strip()
    portfolio_scan: dict[str, Any]
    if portfolio_url:
        try:
            res = review_portfolio_url(portfolio_url)
            portfolio_scan = {"status": "scanned", **res}
        except Exception as exc:
            portfolio_scan = {"status": "error", "target_url": portfolio_url, "score": None, "error": str(exc)[:220]}
    else:
        portfolio_scan = {"status": "not_linked", "score": None, "note": "No portfolio URL linked."}

    # 5. LeetCode live public GraphQL stats
    lc_user = str(connected_accounts.get("leetcode_username") or "").strip()
    leetcode_scan: dict[str, Any]
    if lc_user:
        try:
            stats = fetch_leetcode_stats(lc_user)
            leetcode_scan = {"status": "scanned", "stats": stats}
        except Exception as exc:
            leetcode_scan = {"status": "error", "username": lc_user, "error": str(exc)[:220]}
    else:
        leetcode_scan = {"status": "not_linked", "note": "No LeetCode username linked."}

    # Aggregate candidate-level improvement areas / interview probes for HR
    improvement_areas: list[dict[str, str]] = []
    if resume_scan.get("improvement_plan"):
        for item in resume_scan["improvement_plan"]["items"][:4]:
            improvement_areas.append({
                "source": "Resume ATS",
                "priority": str(item["priority"]),
                "issue": str(item["title"]),
                "detail": str(item["evidence"]),
            })
    if github_scan.get("findings"):
        for f in github_scan["findings"]:
            if not f.get("passed"):
                improvement_areas.append({
                    "source": "GitHub",
                    "priority": "medium",
                    "issue": str(f["label"]),
                    "detail": str(f["fix"]),
                })
    if portfolio_scan.get("findings"):
        for f in portfolio_scan["findings"]:
            if not f.get("passed"):
                improvement_areas.append({
                    "source": "Portfolio",
                    "priority": "low",
                    "issue": str(f["label"]),
                    "detail": str(f["fix"]),
                })
    for tip in linkedin_scan.get("improvement_tips") or []:
        improvement_areas.append({
            "source": "LinkedIn",
            "priority": "low",
            "issue": "LinkedIn profile link",
            "detail": tip,
        })

    # Transparent signal coverage summary (never uses protected traits!)
    signals_checked = [
        resume_scan["status"] == "scanned",
        github_scan["status"] in {"scanned_profile", "scanned_repo"},
        portfolio_scan["status"] == "scanned",
        leetcode_scan["status"] == "scanned",
        linkedin_scan["status"] in {"verified_format", "link_only"},
    ]
    weighted_parts: list[tuple[float, float]] = []
    if resume_scan.get("score") is not None:
        weighted_parts.append((float(resume_scan["score"]), 0.55))
    if github_scan.get("score") is not None:
        weighted_parts.append((float(github_scan["score"]), 0.25))
    if portfolio_scan.get("score") is not None:
        weighted_parts.append((float(portfolio_scan["score"]), 0.20))
    overall_est = (
        round(sum(s * w for s, w in weighted_parts) / sum(w for _, w in weighted_parts))
        if weighted_parts
        else None
    )

    return {
        "scanned_at": datetime.now(timezone.utc).isoformat(),
        "is_estimate": True,
        "decision_policy": "Signal scan is advisory only — never uses name, gender, photo, or college brand. A human makes every hiring decision.",
        "overall_estimate": overall_est,
        "signals_active": sum(1 for ok in signals_checked if ok),
        "signals_total": len(signals_checked),
        "resume": resume_scan,
        "linkedin": linkedin_scan,
        "github": github_scan,
        "portfolio": portfolio_scan,
        "leetcode": leetcode_scan,
        "improvement_areas": improvement_areas[:10],
    }
