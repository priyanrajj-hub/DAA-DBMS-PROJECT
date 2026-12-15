"""Connected social/coding normalizers (LinkedIn, Instagram, Email, LeetCode) & live LeetCode GraphQL fetcher.

Strictly uses official public endpoints & user-supplied links — zero scraping of LinkedIn or Instagram.
"""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

from core.career.market_data import _cache_get, _cache_set

LEETCODE_TTL_SECONDS = 6 * 3600
_LC_USERNAME_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
_IG_HANDLE_RE = re.compile(r"^[A-Za-z0-9._]{1,30}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

_LC_QUERY = """
query getUserProfile($username: String!) {
  matchedUser(username: $username) {
    username
    profile {
      ranking
      reputation
    }
    submitStatsGlobal {
      acSubmissionNum {
        difficulty
        count
      }
    }
    languageProblemCount {
      languageName
      problemsSolved
    }
  }
  userContestRanking(username: $username) {
    rating
    attendedContestsCount
    topPercentage
  }
  recentAcSubmissionList(username: $username, limit: 5) {
    title
    titleSlug
    timestamp
  }
}
""".strip()


def normalize_leetcode_username(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if val.startswith(("http://", "https://")):
        parsed = urlparse(val)
        host = (parsed.hostname or "").lower()
        if host not in {"leetcode.com", "www.leetcode.com"}:
            raise ValueError("LeetCode URL must be on leetcode.com.")
        parts = [p for p in parsed.path.split("/") if p]
        if parts and parts[0].lower() == "u" and len(parts) >= 2:
            val = parts[1]
        elif parts:
            val = parts[0]
        else:
            raise ValueError("Include your LeetCode username (e.g. https://leetcode.com/u/yourname/).")
    val = val.lstrip("@").strip("/")
    if not _LC_USERNAME_RE.match(val):
        raise ValueError("LeetCode username must be 1–40 characters (letters, numbers, _ or -).")
    return val


def normalize_instagram_url(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if val.startswith(("http://", "https://")):
        parsed = urlparse(val)
        if parsed.scheme.lower() != "https":
            raise ValueError("Instagram URL must use https://.")
        host = (parsed.hostname or "").lower()
        if host not in {"instagram.com", "www.instagram.com"}:
            raise ValueError("Instagram URL must be hosted on instagram.com.")
        parts = [p for p in parsed.path.split("/") if p]
        if not parts or not _IG_HANDLE_RE.match(parts[0]):
            raise ValueError("Provide a valid Instagram profile handle or URL.")
        return f"https://www.instagram.com/{parts[0]}/"
    handle = val.lstrip("@").strip("/")
    if not _IG_HANDLE_RE.match(handle):
        raise ValueError("Instagram handle may only contain letters, numbers, periods, or underscores.")
    return f"https://www.instagram.com/{handle}/"


def normalize_contact_email(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if len(val) > 160 or not _EMAIL_RE.match(val):
        raise ValueError("Enter a valid contact email address.")
    return val.lower()


def fetch_leetcode_stats(raw_username: str, *, force_refresh: bool = False) -> dict[str, Any]:
    """Fetch public LeetCode profile stats via official GraphQL endpoint (6h cache, never mocks data)."""
    username = normalize_leetcode_username(raw_username)
    if not username:
        raise ValueError("LeetCode username is required.")

    cache_key = f"leetcode:{username.lower()}"
    if not force_refresh:
        cached = _cache_get(cache_key)
        if isinstance(cached, dict):
            return {**cached, "cached": True}

    try:
        res = httpx.post(
            "https://leetcode.com/graphql",
            headers={
                "Content-Type": "application/json",
                "Referer": "https://leetcode.com/",
                "User-Agent": "AllocIQ-Career-Platform/1.0",
            },
            json={"query": _LC_QUERY, "variables": {"username": username}},
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise RuntimeError("LeetCode public API is unreachable right now. Try again shortly.") from exc

    if res.status_code != 200:
        raise RuntimeError(f"LeetCode returned HTTP {res.status_code}.")

    try:
        body = res.json()
    except ValueError as exc:
        raise RuntimeError("Unexpected non-JSON response from LeetCode.") from exc

    user = (body.get("data") or {}).get("matchedUser")
    if not user:
        raise LookupError(f"LeetCode user '{username}' was not found.")

    stats_list = (user.get("submitStatsGlobal") or {}).get("acSubmissionNum") or []
    counts = {str(item.get("difficulty") or "").lower(): int(item.get("count") or 0) for item in stats_list if isinstance(item, dict)}

    langs_raw = user.get("languageProblemCount") or []
    languages = sorted(
        [
            {"language": str(x.get("languageName") or ""), "solved": int(x.get("problemsSolved") or 0)}
            for x in langs_raw
            if isinstance(x, dict) and x.get("languageName")
        ],
        key=lambda x: x["solved"],
        reverse=True,
    )[:6]

    contest = (body.get("data") or {}).get("userContestRanking") or {}
    recent_raw = (body.get("data") or {}).get("recentAcSubmissionList") or []
    recent = [
        {
            "title": str(r.get("title") or ""),
            "url": f"https://leetcode.com/problems/{r.get('titleSlug')}/" if r.get("titleSlug") else "",
            "timestamp": r.get("timestamp"),
        }
        for r in recent_raw[:5]
        if isinstance(r, dict) and r.get("title")
    ]

    profile = user.get("profile") or {}
    payload: dict[str, Any] = {
        "username": str(user.get("username") or username),
        "profile_url": f"https://leetcode.com/u/{username}/",
        "total_solved": counts.get("all", 0),
        "easy": counts.get("easy", 0),
        "medium": counts.get("medium", 0),
        "hard": counts.get("hard", 0),
        "ranking": int(profile.get("ranking")) if profile.get("ranking") else None,
        "reputation": int(profile.get("reputation") or 0),
        "contest_rating": round(float(contest["rating"])) if contest.get("rating") is not None else None,
        "contest_attended": int(contest.get("attendedContestsCount") or 0),
        "languages": languages,
        "recent_accepted": recent,
        "source": "LeetCode public GraphQL",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
    }
    _cache_set(cache_key, "leetcode", payload, LEETCODE_TTL_SECONDS, "Public stats from leetcode.com/graphql (6h cache)")
    return {**payload, "cached": False}
