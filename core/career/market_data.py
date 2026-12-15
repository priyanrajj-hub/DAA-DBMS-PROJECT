"""Live job market & skill taxonomy connectors with license attribution, persistent caching, and verified free resources.

Sources & Licenses:
- Remotive API: public remote jobs feed. Mandatory link back + source attribution; <= 4 calls/day recommended (6h cache TTL).
- ESCO API (European Commission): Commission Decision 2011/833/EU open reuse. Attribution required.
- O*NET Database: CC BY 4.0 (USDOL/ETA). Bundled compact subset with mandatory attribution + modification notice.
- Adzuna India API (optional): official API behind ADZUNA_APP_ID / ADZUNA_APP_KEY (academic/evaluation free tier). Zero scraping.
"""
from __future__ import annotations

import html
import logging
import os
import re
import threading
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

from core.career.ats_scorer import SKILLS, find_skills
from core.config import get_supabase_service_role_key, get_supabase_url

logger = logging.getLogger(__name__)

_LOCAL_CACHE_MAX = 64
_local_lock = threading.Lock()
_local_cache: OrderedDict[str, tuple[float, Any]] = OrderedDict()

REMOTIVE_TTL_SECONDS = 6 * 3600       # <= 4 requests/day per query per Remotive guidelines
JOBICY_TTL_SECONDS = 6 * 3600
ARBEITNOW_TTL_SECONDS = 6 * 3600
ADZUNA_TTL_SECONDS = 6 * 3600
ESCO_TTL_SECONDS = 7 * 24 * 3600

ATTRIBUTIONS: dict[str, dict[str, str]] = {
    "remotive": {
        "name": "Remotive",
        "license": "Remotive Public API Terms (attribution & link-back required; cached 6h)",
        "text": "Powered by Remotive — live remote jobs linked directly to original Remotive listings.",
        "url": "https://remotive.com",
    },
    "jobicy": {
        "name": "Jobicy",
        "license": "Jobicy Public Remote Jobs API (attribution & direct link-back; cached 6h)",
        "text": "Live remote engineering & data roles via Jobicy.",
        "url": "https://jobicy.com",
    },
    "arbeitnow": {
        "name": "Arbeitnow",
        "license": "Arbeitnow Public Job Board API (direct link-back; cached 6h)",
        "text": "Live tech & global listings via Arbeitnow.",
        "url": "https://www.arbeitnow.com",
    },
    "onet": {
        "name": "O*NET Database (curated subset)",
        "license": "CC BY 4.0",
        "text": (
            "Includes information from the O*NET Database by the U.S. Department of Labor, "
            "Employment and Training Administration (USDOL/ETA). Used under the CC BY 4.0 license. "
            "O*NET® is a trademark of USDOL/ETA. AllocIQ has modified/summarized this occupation-skill subset; "
            "USDOL/ETA has not approved, endorsed, or tested these modifications."
        ),
        "url": "https://creativecommons.org/licenses/by/4.0/",
    },
    "esco": {
        "name": "ESCO (European Commission)",
        "license": "Commission Decision 2011/833/EU",
        "text": "This service uses the ESCO classification of the European Commission.",
        "url": "https://ec.europa.eu/esco/portal",
    },
    "adzuna_in": {
        "name": "Adzuna India API",
        "license": "Adzuna API Free Tier (academic/evaluation use; attribution required)",
        "text": "Jobs in India powered by Adzuna API.",
        "url": "https://www.adzuna.in",
    },
}

# Compact modified occupation -> core technical skill mapping aligned with O*NET-SOC tech roles (CC BY 4.0).
ONET_ROLE_SKILLS: dict[str, list[str]] = {
    "software developer": ["python", "java", "javascript", "sql", "git", "rest", "docker", "testing", "data structures", "algorithms"],
    "backend developer": ["python", "sql", "postgresql", "rest", "docker", "kubernetes", "git", "linux", "ci/cd", "testing"],
    "frontend developer": ["javascript", "typescript", "react", "html", "css", "tailwind", "git", "testing", "accessibility", "rest"],
    "full stack developer": ["javascript", "typescript", "react", "node.js", "sql", "postgresql", "docker", "git", "rest", "ci/cd"],
    "data analyst": ["sql", "python", "pandas", "excel", "data analysis", "power bi", "tableau", "data visualization", "mysql"],
    "data scientist": ["python", "sql", "machine learning", "pandas", "numpy", "scikit-learn", "deep learning", "data analysis", "pytorch"],
    "machine learning engineer": ["python", "machine learning", "deep learning", "pytorch", "tensorflow", "scikit-learn", "docker", "linux", "git", "sql"],
    "devops engineer": ["linux", "docker", "kubernetes", "aws", "terraform", "ci/cd", "github actions", "git", "python", "security"],
    "embedded engineer": ["c++", "embedded", "iot", "linux", "verilog", "vhdl", "matlab", "signal processing", "python", "git"],
    "cloud engineer": ["aws", "azure", "gcp", "docker", "kubernetes", "terraform", "linux", "networking", "security", "ci/cd"],
    "data engineer": ["python", "sql", "postgresql", "spark", "airflow", "kafka", "dbt", "snowflake", "docker", "aws"],
    "security engineer": ["security", "linux", "python", "networking", "oauth", "aws", "docker", "kubernetes", "ci/cd", "git"],
    "qa engineer": ["testing", "pytest", "jest", "playwright", "python", "javascript", "sql", "ci/cd", "git", "rest"],
    "android developer": ["java", "git", "rest", "testing", "sql", "firebase", "ci/cd", "data structures", "algorithms"],
}

# Free learning resources — every URL below returned HTTP 200 on 2026-12-14.
VERIFIED_DATE = "2026-12-14"
FREE_RESOURCES: dict[str, dict[str, str]] = {
    "python": {"title": "The Official Python Tutorial", "provider": "Python Software Foundation", "url": "https://docs.python.org/3/tutorial/"},
    "java": {"title": "The Java Tutorials", "provider": "Oracle Docs", "url": "https://docs.oracle.com/javase/tutorial/"},
    "javascript": {"title": "Learn Web Development (JavaScript)", "provider": "MDN Web Docs", "url": "https://developer.mozilla.org/en-US/docs/Learn_web_development"},
    "html": {"title": "Learn Web Development (HTML/CSS)", "provider": "MDN Web Docs", "url": "https://developer.mozilla.org/en-US/docs/Learn_web_development"},
    "css": {"title": "Learn Web Development (CSS)", "provider": "MDN Web Docs", "url": "https://developer.mozilla.org/en-US/docs/Learn_web_development"},
    "typescript": {"title": "TypeScript Documentation Handbook", "provider": "TypeScript", "url": "https://www.typescriptlang.org/docs/"},
    "react": {"title": "React Official Learn Guide", "provider": "React Team", "url": "https://react.dev/learn"},
    "node.js": {"title": "Introduction to Node.js", "provider": "OpenJS / Node.js", "url": "https://nodejs.org/learn/getting-started/introduction-to-nodejs"},
    "sql": {"title": "Interactive SQL Lessons", "provider": "SQLBolt", "url": "https://sqlbolt.com/"},
    "postgresql": {"title": "PostgreSQL Official Tutorial", "provider": "PostgreSQL Global Dev Group", "url": "https://www.postgresql.org/docs/current/tutorial.html"},
    "fastapi": {"title": "FastAPI Tutorial — User Guide", "provider": "FastAPI", "url": "https://fastapi.tiangolo.com/tutorial/"},
    "django": {"title": "Writing Your First Django App", "provider": "Django Project", "url": "https://docs.djangoproject.com/en/stable/intro/tutorial01/"},
    "docker": {"title": "Docker Get Started Guide", "provider": "Docker Docs", "url": "https://docs.docker.com/get-started/"},
    "kubernetes": {"title": "Learn Kubernetes Basics", "provider": "Kubernetes Docs", "url": "https://kubernetes.io/docs/tutorials/kubernetes-basics/"},
    "git": {"title": "Pro Git Book (Free Online)", "provider": "Git SCM", "url": "https://git-scm.com/book/en/v2"},
    "github actions": {"title": "GitHub Actions Documentation", "provider": "GitHub Docs", "url": "https://docs.github.com/en/actions"},
    "ci/cd": {"title": "GitHub Actions CI/CD Docs", "provider": "GitHub Docs", "url": "https://docs.github.com/en/actions"},
    "terraform": {"title": "Terraform Tutorials", "provider": "HashiCorp Developer", "url": "https://developer.hashicorp.com/terraform/tutorials"},
    "go": {"title": "A Tour of Go", "provider": "Go Team", "url": "https://go.dev/tour/"},
    "rust": {"title": "The Rust Programming Language Book", "provider": "Rust Project", "url": "https://doc.rust-lang.org/book/"},
    "graphql": {"title": "Introduction to GraphQL", "provider": "GraphQL Foundation", "url": "https://graphql.org/learn/"},
    "testing": {"title": "pytest Getting Started", "provider": "pytest Docs", "url": "https://docs.pytest.org/en/stable/getting-started.html"},
    "pytest": {"title": "pytest Getting Started", "provider": "pytest Docs", "url": "https://docs.pytest.org/en/stable/getting-started.html"},
    "aws": {"title": "AWS Skill Builder Free Training", "provider": "AWS", "url": "https://aws.amazon.com/training/digital/"},
    "linux": {"title": "The Missing Semester of Your CS Education", "provider": "MIT CSAIL", "url": "https://missing.csail.mit.edu/"},
    "pandas": {"title": "pandas Getting Started Tutorials", "provider": "pandas Docs", "url": "https://pandas.pydata.org/docs/getting_started/"},
    "scikit-learn": {"title": "scikit-learn Getting Started", "provider": "scikit-learn", "url": "https://scikit-learn.org/stable/getting_started.html"},
    "machine learning": {"title": "Machine Learning Crash Course", "provider": "Google Developers", "url": "https://developers.google.com/machine-learning/crash-course"},
    "deep learning": {"title": "PyTorch Official Tutorials", "provider": "PyTorch", "url": "https://pytorch.org/tutorials/"},
    "pytorch": {"title": "PyTorch Official Tutorials", "provider": "PyTorch", "url": "https://pytorch.org/tutorials/"},
    "tensorflow": {"title": "TensorFlow Tutorials", "provider": "TensorFlow", "url": "https://www.tensorflow.org/tutorials"},
}
DEFAULT_RESOURCE = {
    "title": "Developer Learning Roadmaps & Practice",
    "provider": "roadmap.sh / freeCodeCamp",
    "url": "https://roadmap.sh/",
}


def get_free_resource(skill: str) -> dict[str, Any]:
    res = FREE_RESOURCES.get(skill.lower(), DEFAULT_RESOURCE)
    return {
        **res,
        "is_free": True,
        "link_verified_at": VERIFIED_DATE,
    }


def _safe_https_url(raw: str | None) -> bool:
    if not raw or not isinstance(raw, str):
        return False
    p = urlparse(raw.strip())
    return p.scheme.lower() == "https" and bool(p.hostname)


def _cache_get(key: str) -> Any | None:
    now = time.time()
    with _local_lock:
        hit = _local_cache.get(key)
        if hit and hit[0] > now:
            _local_cache.move_to_end(key)
            return hit[1]

    url, srv = get_supabase_url(), get_supabase_service_role_key()
    if not (url and srv):
        return None
    try:
        res = httpx.get(
            f"{url}/rest/v1/external_api_cache",
            headers={"apikey": srv, "Authorization": f"Bearer {srv}"},
            params={"cache_key": f"eq.{key}", "select": "payload_json,expires_at"},
            timeout=5.0,
        )
        if res.status_code != 200:
            return None
        rows = res.json()
        if not rows:
            return None
        exp = datetime.fromisoformat(str(rows[0]["expires_at"]).replace("Z", "+00:00"))
        if exp <= datetime.now(timezone.utc):
            return None
        payload = rows[0]["payload_json"]
        with _local_lock:
            _local_cache[key] = (exp.timestamp(), payload)
            _local_cache.move_to_end(key)
        return payload
    except (httpx.HTTPError, ValueError, KeyError):
        return None


def _cache_set(key: str, source: str, payload: Any, ttl_seconds: int, attribution: str) -> None:
    exp_ts = time.time() + ttl_seconds
    with _local_lock:
        _local_cache[key] = (exp_ts, payload)
        _local_cache.move_to_end(key)
        while len(_local_cache) > _LOCAL_CACHE_MAX:
            _local_cache.popitem(last=False)

    url, srv = get_supabase_url(), get_supabase_service_role_key()
    if not (url and srv):
        return
    try:
        exp_iso = (datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds)).isoformat()
        httpx.post(
            f"{url}/rest/v1/external_api_cache",
            headers={
                "apikey": srv,
                "Authorization": f"Bearer {srv}",
                "Content-Type": "application/json",
                "Prefer": "resolution=merge-duplicates",
            },
            json={
                "cache_key": key[:200],
                "source": source[:40],
                "payload_json": payload,
                "attribution": attribution,
                "expires_at": exp_iso,
            },
            timeout=5.0,
        )
    except httpx.HTTPError as exc:
        logger.warning("Failed to persist external cache for %s: %s", key, exc)


_ROLE_SYNONYMS: dict[str, set[str]] = {
    "software": {"software", "developer", "engineer", "programming", "backend", "frontend", "full-stack", "fullstack", "devops", "sre"},
    "developer": {"developer", "engineer", "software", "programmer", "backend", "frontend", "full-stack", "fullstack"},
    "engineer": {"engineer", "developer", "software", "devops", "sre", "architect"},
    "backend": {"backend", "api", "server", "python", "java", "node", "go", "sql", "database"},
    "frontend": {"frontend", "react", "typescript", "javascript", "ui", "css", "web"},
    "fullstack": {"full-stack", "fullstack", "developer", "engineer", "react", "node", "python"},
    "data": {"data", "analyst", "analytics", "sql", "bi", "ml", "machine learning", "etl", "python"},
    "ml": {"machine learning", "ml", "ai", "data scientist", "pytorch", "tensorflow", "deep learning"},
    "devops": {"devops", "sre", "cloud", "kubernetes", "docker", "terraform", "ci/cd", "infrastructure"},
    "security": {"security", "cybersecurity", "infosec", "appsec", "soc", "pentest"},
}


def _filter_and_rank_jobs(jobs: list[dict[str, Any]], norm_role: str) -> list[dict[str, Any]]:
    if not norm_role:
        return jobs
    raw_tokens = [t for t in re.split(r"[^a-z0-9+#.]+", norm_role) if len(t) >= 2]
    terms: set[str] = set(raw_tokens)
    for tok in raw_tokens:
        terms.update(_ROLE_SYNONYMS.get(tok, set()))
    if not terms:
        return jobs

    scored: list[tuple[int, dict[str, Any]]] = []
    for job in jobs:
        title = str(job.get("title") or "").lower()
        cat = str(job.get("category") or "").lower()
        desc = str(job.get("description") or "").lower()
        pts = 0
        title_or_cat_hits = 0
        desc_hits = 0
        for t in terms:
            pat = re.escape(t)
            if re.search(rf"(?<![a-z0-9]){pat}(?![a-z0-9])", title):
                pts += 6
                title_or_cat_hits += 1
            elif re.search(rf"(?<![a-z0-9]){pat}(?![a-z0-9])", cat):
                pts += 4
                title_or_cat_hits += 1
            elif re.search(rf"(?<![a-z0-9]){pat}(?![a-z0-9])", desc):
                pts += 1
                desc_hits += 1
        # Require a title/category match OR >= 2 distinct role/synonym description matches
        # so incidental mentions like "data" in a Rails job or "software" in a Sales job are excluded.
        if title_or_cat_hits >= 1 or desc_hits >= 2:
            scored.append((pts, job))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [j for _, j in scored]


def _clean_text(raw: Any, max_len: int = 4000) -> str:
    txt = html.unescape(re.sub(r"<[^>]+>", " ", str(raw or "")))
    return re.sub(r"\s+", " ", txt).strip()[:max_len]


def _format_jobicy_salary(j: dict[str, Any]) -> str:
    lo = j.get("salaryMin") or j.get("annualSalaryMin")
    hi = j.get("salaryMax") or j.get("annualSalaryMax")
    cur = str(j.get("salaryCurrency") or "USD").strip()
    if lo and hi:
        try:
            return f"{cur} {int(float(lo)):,}–{int(float(hi)):,}"
        except (TypeError, ValueError):
            return ""
    return ""


def fetch_remotive_jobs(role: str) -> list[dict[str, Any]]:
    """Fetch Remotive's public feed once per 6h (<= 4 req/day total) and filter locally by role relevance."""
    norm_role = role.strip().lower()[:60]
    cache_key = "remotive:feed"
    trimmed = _cache_get(cache_key)
    if trimmed is None:
        try:
            res = httpx.get(
                "https://remotive.com/api/remote-jobs",
                params={"limit": 100},
                headers={"User-Agent": "AllocIQ-Career-Platform/1.0"},
                timeout=15.0,
            )
            res.raise_for_status()
            jobs = res.json().get("jobs", [])
            if not isinstance(jobs, list):
                jobs = []
            trimmed = [
                {
                    "title": _clean_text(j.get("title") or "Role", 180),
                    "company_name": _clean_text(j.get("company_name") or "Company", 120),
                    "company_logo": str(j.get("company_logo") or "") if _safe_https_url(j.get("company_logo")) else "",
                    "category": _clean_text(j.get("category") or "", 80),
                    "location": _clean_text(j.get("candidate_required_location") or "Remote", 80),
                    "remote": True,
                    "salary": _clean_text(j.get("salary") or "", 80),
                    "tags": [str(t)[:30] for t in (j.get("tags") or []) if str(t).strip()][:5],
                    "url": str(j.get("url") or ""),
                    "description": _clean_text(j.get("description") or "", 4000),
                    "published_at": str(j.get("publication_date") or ""),
                    "source": "remotive",
                }
                for j in jobs
                if isinstance(j, dict) and _safe_https_url(j.get("url"))
            ]
            _cache_set(cache_key, "remotive", trimmed, REMOTIVE_TTL_SECONDS, ATTRIBUTIONS["remotive"]["text"])
        except (httpx.HTTPError, ValueError):
            return []
    return _filter_and_rank_jobs(trimmed, norm_role)


def fetch_jobicy_jobs(role: str) -> list[dict[str, Any]]:
    """Fetch Jobicy's public remote engineering & data feeds (cached 6h, zero scraping)."""
    norm_role = role.strip().lower()[:60]
    cache_key = "jobicy:tech_feed"
    trimmed = _cache_get(cache_key)
    if trimmed is None:
        collected: list[dict[str, Any]] = []
        seen_ids: set[str] = set()
        for industry in ("engineering", "data-science"):
            try:
                res = httpx.get(
                    "https://jobicy.com/api/v2/remote-jobs",
                    params={"count": 50, "industry": industry},
                    headers={"User-Agent": "AllocIQ-Career-Platform/1.0"},
                    timeout=12.0,
                )
                res.raise_for_status()
                items = res.json().get("jobs", [])
                if not isinstance(items, list):
                    continue
                for j in items:
                    if not isinstance(j, dict) or not _safe_https_url(j.get("url")):
                        continue
                    jid = str(j.get("id") or j.get("url"))
                    if jid in seen_ids:
                        continue
                    seen_ids.add(jid)
                    inds = j.get("jobIndustry") or []
                    cat = ", ".join(str(x) for x in inds[:2]) if isinstance(inds, list) else str(inds)
                    collected.append({
                        "title": _clean_text(j.get("jobTitle") or "Role", 180),
                        "company_name": _clean_text(j.get("companyName") or "Company", 120),
                        "company_logo": str(j.get("companyLogo") or "") if _safe_https_url(j.get("companyLogo")) else "",
                        "category": _clean_text(cat or industry, 80),
                        "location": _clean_text(j.get("jobGeo") or "Remote", 80),
                        "remote": True,
                        "salary": _format_jobicy_salary(j),
                        "tags": [str(x)[:30] for x in (j.get("jobType") or []) if str(x).strip()][:3] if isinstance(j.get("jobType"), list) else [],
                        "url": str(j.get("url") or ""),
                        "description": _clean_text(j.get("jobDescription") or j.get("jobExcerpt") or "", 4000),
                        "published_at": str(j.get("pubDate") or ""),
                        "source": "jobicy",
                    })
            except (httpx.HTTPError, ValueError):
                continue
        if not collected:
            return []
        trimmed = collected
        _cache_set(cache_key, "jobicy", trimmed, JOBICY_TTL_SECONDS, ATTRIBUTIONS["jobicy"]["text"])
    return _filter_and_rank_jobs(trimmed, norm_role)


def fetch_arbeitnow_jobs(role: str) -> list[dict[str, Any]]:
    """Fetch Arbeitnow's public job board feed (page 1, ~300 listings; cached 6h, zero scraping)."""
    norm_role = role.strip().lower()[:60]
    cache_key = "arbeitnow:feed_p1"
    trimmed = _cache_get(cache_key)
    if trimmed is None:
        try:
            res = httpx.get(
                "https://www.arbeitnow.com/api/job-board-api",
                headers={"User-Agent": "AllocIQ-Career-Platform/1.0"},
                timeout=12.0,
            )
            res.raise_for_status()
            items = res.json().get("data", [])
            if not isinstance(items, list):
                items = []
            trimmed = [
                {
                    "title": _clean_text(j.get("title") or "Role", 180),
                    "company_name": _clean_text(j.get("company_name") or "Company", 120),
                    "company_logo": "",
                    "category": _clean_text(", ".join(str(t) for t in (j.get("tags") or [])[:2]), 80),
                    "location": _clean_text(j.get("location") or ("Remote" if j.get("remote") else "Global"), 80),
                    "remote": bool(j.get("remote")),
                    "salary": "",
                    "tags": [str(t)[:30] for t in (j.get("tags") or []) if str(t).strip()][:5],
                    "url": str(j.get("url") or ""),
                    "description": _clean_text(j.get("description") or "", 4000),
                    "published_at": str(j.get("created_at") or ""),
                    "source": "arbeitnow",
                }
                for j in items
                if isinstance(j, dict) and _safe_https_url(j.get("url"))
            ]
            _cache_set(cache_key, "arbeitnow", trimmed, ARBEITNOW_TTL_SECONDS, ATTRIBUTIONS["arbeitnow"]["text"])
        except (httpx.HTTPError, ValueError):
            return []
    return _filter_and_rank_jobs(trimmed, norm_role)


def fetch_live_market_jobs(
    role: str = "",
    *,
    source: str = "",
    remote_only: bool = False,
) -> tuple[list[dict[str, Any]], dict[str, int], int]:
    """Unified multi-source live jobs feed (Remotive + Jobicy + Arbeitnow), deduplicated & attributed."""
    all_remotive = fetch_remotive_jobs("")
    all_jobicy = fetch_jobicy_jobs("")
    all_arbeitnow = fetch_arbeitnow_jobs("")

    source_counts = {
        "remotive": len(all_remotive),
        "jobicy": len(all_jobicy),
        "arbeitnow": len(all_arbeitnow),
    }

    combined: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()
    for j in all_jobicy + all_remotive + all_arbeitnow:
        key = (str(j.get("title") or "").lower(), str(j.get("company_name") or "").lower())
        if key in seen_keys:
            continue
        seen_keys.add(key)
        combined.append(j)
    total_pool = len(combined)

    filtered = combined
    if source in {"remotive", "jobicy", "arbeitnow"}:
        filtered = [j for j in filtered if j.get("source") == source]
    if remote_only:
        filtered = [j for j in filtered if bool(j.get("remote"))]
    ranked = _filter_and_rank_jobs(filtered, role.strip().lower()[:60]) if role.strip() else filtered
    return ranked, source_counts, total_pool


def fetch_adzuna_india_jobs(role: str) -> tuple[list[dict[str, Any]], bool]:
    """Optional official India jobs API (never scrapes LinkedIn/Naukri). Returns (jobs, configured)."""
    app_id = os.environ.get("ADZUNA_APP_ID", "").strip()
    app_key = os.environ.get("ADZUNA_APP_KEY", "").strip()
    if not (app_id and app_key):
        return [], False

    norm_role = role.strip().lower()[:60]
    cache_key = f"adzuna_in:{norm_role}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached, True

    try:
        res = httpx.get(
            "https://api.adzuna.com/v1/api/jobs/in/search/1",
            params={
                "app_id": app_id,
                "app_key": app_key,
                "what": norm_role,
                "results_per_page": 25,
                "content-type": "application/json",
            },
            timeout=12.0,
        )
        res.raise_for_status()
        results = res.json().get("results", [])
        trimmed = [
            {
                "title": str(j.get("title") or "Role"),
                "company_name": str((j.get("company") or {}).get("display_name") or "Company"),
                "url": str(j.get("redirect_url") or ""),
                "description": str(j.get("description") or "")[:3000],
                "source": "adzuna_in",
            }
            for j in results
            if isinstance(j, dict) and _safe_https_url(j.get("redirect_url"))
        ]
        _cache_set(cache_key, "adzuna_in", trimmed, ADZUNA_TTL_SECONDS, ATTRIBUTIONS["adzuna_in"]["text"])
        return trimmed, True
    except (httpx.HTTPError, ValueError):
        return [], True


def fetch_esco_skills_for_role(role: str) -> list[str]:
    norm_role = role.strip().lower()[:60]
    cache_key = f"esco:{norm_role}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    try:
        res = httpx.get(
            "https://ec.europa.eu/esco/api/search",
            params={"text": norm_role, "type": "skill", "limit": 12, "language": "en"},
            timeout=8.0,
        )
        res.raise_for_status()
        embedded = res.json().get("_embedded", {}).get("results", [])
        titles = [
            str(item.get("title") or "").strip().lower()
            for item in embedded
            if isinstance(item, dict) and item.get("title")
        ]
        _cache_set(cache_key, "esco", titles, ESCO_TTL_SECONDS, ATTRIBUTIONS["esco"]["text"])
        return titles
    except (httpx.HTTPError, ValueError):
        return []


def get_onet_skills_for_role(role: str) -> list[str]:
    low = role.strip().lower()
    if low in ONET_ROLE_SKILLS:
        return ONET_ROLE_SKILLS[low]
    for k, vals in ONET_ROLE_SKILLS.items():
        if any(tok in low for tok in k.split() if len(tok) >= 4):
            return vals
    return ONET_ROLE_SKILLS["software developer"]


def compute_skill_gaps(
    role: str,
    user_skills: set[str],
) -> dict[str, Any]:
    """Compute ranked skill gaps with demand %, sample size, verified free resources, and attributions."""
    market_jobs, source_counts, _total_pool = fetch_live_market_jobs(role)
    india_jobs, india_configured = fetch_adzuna_india_jobs(role)
    esco_terms = fetch_esco_skills_for_role(role)
    onet_core = get_onet_skills_for_role(role)

    all_jobs = market_jobs + india_jobs
    sample_size = len(all_jobs)

    demand: dict[str, int] = {s: 0 for s in SKILLS}
    for j in all_jobs:
        found = find_skills(f"{j.get('title', '')} {j.get('description', '')}")
        for s in found:
            demand[s] += 1

    # Include O*NET core skills as baseline taxonomy markers even if live postings returned 0
    candidate_skills = set(onet_core)
    if sample_size > 0:
        ranked_live = sorted((s for s in SKILLS if demand[s] > 0), key=lambda s: (-demand[s], s))[:16]
        candidate_skills.update(ranked_live)

    gaps: list[dict[str, Any]] = []
    have: list[str] = []
    for sk in sorted(candidate_skills, key=lambda s: (-demand.get(s, 0), s not in onet_core, s)):
        cnt = demand.get(sk, 0)
        pct = round(100 * cnt / sample_size) if sample_size > 0 else 0
        entry = {
            "skill": sk,
            "demand_count": cnt,
            "demand_pct": pct,
            "sample_size": sample_size,
            "in_onet_core": sk in onet_core,
            "resource": get_free_resource(sk),
        }
        if sk in user_skills:
            have.append(sk)
        else:
            gaps.append(entry)

    sources_used = [ATTRIBUTIONS["jobicy"], ATTRIBUTIONS["arbeitnow"], ATTRIBUTIONS["remotive"], ATTRIBUTIONS["onet"], ATTRIBUTIONS["esco"]]
    if india_configured:
        sources_used.append(ATTRIBUTIONS["adzuna_in"])

    return {
        "target_role": role.strip(),
        "sample_size": sample_size,
        "remotive_count": sum(1 for j in market_jobs if j.get("source") == "remotive"),
        "jobicy_count": sum(1 for j in market_jobs if j.get("source") == "jobicy"),
        "arbeitnow_count": sum(1 for j in market_jobs if j.get("source") == "arbeitnow"),
        "source_counts": source_counts,
        "india_jobs_count": len(india_jobs),
        "india_source_status": (
            f"Adzuna India active ({len(india_jobs)} jobs)"
            if india_configured
            else "Disabled (set ADZUNA_APP_ID & ADZUNA_APP_KEY for official India job feed; no scraping used)"
        ),
        "esco_related_terms": esco_terms[:8],
        "have": sorted(have),
        "gaps": gaps[:12],
        "sample_jobs": all_jobs[:6],
        "attributions": sources_used,
    }


def build_weekly_plan(gaps: list[dict[str, Any]], weeks: int = 6) -> list[dict[str, Any]]:
    """Distribute top skill gaps into a practical week-by-week plan with verified free resources."""
    weeks = max(2, min(weeks, 12))
    top_gaps = gaps[: weeks * 2]
    tasks: list[dict[str, Any]] = []
    for idx, g in enumerate(top_gaps):
        week_no = min(weeks, (idx // 2) + 1)
        res = g.get("resource") or get_free_resource(g["skill"])
        tasks.append({
            "week_no": week_no,
            "skill": g["skill"],
            "title": f"Learn {g['skill']}: {res['title']}",
            "resource_url": res["url"],
            "resource_provider": res.get("provider", ""),
            "is_free": True,
            "link_verified_at": res.get("link_verified_at", VERIFIED_DATE),
            "status": "todo",
        })
    return tasks
