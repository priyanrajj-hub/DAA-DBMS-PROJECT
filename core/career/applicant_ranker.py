"""Phase 6: Explainable, bias-free applicant ranking.

Explicitly excludes name, email, phone, gender, photo/avatar, age, address, location, and
college/institution brand. Always accompanied by human-decision-only guidance.
"""
from __future__ import annotations

from typing import Any

from core.career.ats_scorer import find_skills

DECISION_POLICY = (
    "Decision support only — a human makes every shortlisting and hiring decision. "
    "Ranking uses only job-relevant skills, project relevance, certificates, and stated CGPA eligibility."
)


def rank_applicant(
    job: dict[str, Any],
    candidate: dict[str, Any],
) -> dict[str, Any]:
    """Score a single opt-in candidate strictly on job-relevant structured fields."""
    req_skills = sorted({str(s).strip().lower() for s in (job.get("required_skills") or []) if str(s).strip()})
    if not req_skills:
        req_skills = sorted(find_skills(str(job.get("description") or "")))[:12]

    cand_skills = {str(s).strip().lower() for s in (candidate.get("skills") or []) if str(s).strip()}
    proj_text = " ".join(
        f"{p.get('title', '')} {p.get('description', '')} {' '.join(p.get('tech_stack') or [])}"
        for p in (candidate.get("projects") or [])
        if isinstance(p, dict)
    )
    resume_text = str(candidate.get("resume_text") or "")
    evidence_skills = cand_skills | find_skills(proj_text) | find_skills(resume_text)

    reasons: list[dict[str, Any]] = []

    # 1. Required skill overlap (60 pts)
    if req_skills:
        matched = sorted(s for s in req_skills if s in evidence_skills)
        missing = sorted(s for s in req_skills if s not in evidence_skills)
        skill_pts = round(60 * len(matched) / len(req_skills))
        reasons.append({
            "criterion": "Required skills",
            "points": skill_pts,
            "max_points": 60,
            "detail": f"Matched {len(matched)}/{len(req_skills)} ({', '.join(matched) if matched else 'none'})",
            "missing": missing[:8],
        })
    else:
        skill_pts = 30
        reasons.append({
            "criterion": "Required skills",
            "points": 30,
            "max_points": 60,
            "detail": "Job did not specify required skills (neutral baseline).",
        })

    # 2. Project relevance (25 pts)
    proj_count = len(candidate.get("projects") or [])
    proj_skills = find_skills(proj_text)
    proj_overlap = len(proj_skills.intersection(req_skills)) if req_skills else min(proj_count, 2)
    proj_pts = min(25, (10 if proj_count >= 1 else 0) + proj_overlap * 5)
    reasons.append({
        "criterion": "Relevant projects",
        "points": proj_pts,
        "max_points": 25,
        "detail": f"{proj_count} project(s) listed; {proj_overlap} overlapping required skill(s) demonstrated.",
    })

    # 3. Certificates (5 pts)
    cert_count = len(candidate.get("certificates") or [])
    cert_pts = min(5, cert_count * 2 + (1 if cert_count >= 2 else 0))
    reasons.append({
        "criterion": "Certificates",
        "points": cert_pts,
        "max_points": 5,
        "detail": f"{cert_count} certificate(s) attached.",
    })

    # 4. Stated minimum CGPA eligibility (10 pts)
    min_cgpa = job.get("min_cgpa")
    cand_cgpa = candidate.get("cgpa")
    if min_cgpa is None:
        elig_pts = 10
        elig_detail = "No minimum CGPA specified by posting."
    elif cand_cgpa is None:
        elig_pts = 5
        elig_detail = f"Posting asks for CGPA >= {min_cgpa}; candidate CGPA not provided."
    elif float(cand_cgpa) >= float(min_cgpa):
        elig_pts = 10
        elig_detail = f"Meets stated CGPA threshold ({cand_cgpa} >= {min_cgpa})."
    else:
        elig_pts = 0
        elig_detail = f"Below stated CGPA threshold ({cand_cgpa} < {min_cgpa})."
    reasons.append({
        "criterion": "Eligibility threshold",
        "points": elig_pts,
        "max_points": 10,
        "detail": elig_detail,
    })

    total = max(0, min(100, skill_pts + proj_pts + cert_pts + elig_pts))
    return {
        "score": total,
        "reasons": reasons,
        "excluded_protected_traits": ["name", "email", "gender", "photo", "age", "address", "college_brand"],
        "decision_policy": DECISION_POLICY,
    }
