"""Serverless-safe per-user rate limiter backed by Supabase RPC with bounded local fallback."""
from __future__ import annotations

import logging
import math
import threading
import time
from datetime import datetime, timezone

import httpx
from fastapi import HTTPException, Request

from core.config import get_supabase_service_role_key, get_supabase_url

logger = logging.getLogger(__name__)

_MAX_LOCAL_BUCKETS = 2048
_local_lock = threading.Lock()
_local_buckets: dict[tuple[str, str], tuple[float, int]] = {}


def clear_local_rate_limits() -> None:
    with _local_lock:
        _local_buckets.clear()


def client_ip_key(request: Request | None) -> str:
    if request is None:
        return "ip:unknown"
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() if forwarded else (request.client.host if request.client else "unknown")
    return f"ip:{ip[:64]}"


def _consume_local(user_key: str, bucket: str, limit: int, window_seconds: int) -> tuple[bool, int, int]:
    now = time.time()
    key = (user_key[:120], bucket[:80])
    with _local_lock:
        if len(_local_buckets) >= _MAX_LOCAL_BUCKETS:
            # Drop expired entries first to keep memory strictly bounded.
            expired = [k for k, (win_start, _) in _local_buckets.items() if win_start + window_seconds <= now]
            for k in expired:
                _local_buckets.pop(k, None)
            if len(_local_buckets) >= _MAX_LOCAL_BUCKETS:
                oldest = sorted(_local_buckets.items(), key=lambda kv: kv[1][0])[:256]
                for k, _ in oldest:
                    _local_buckets.pop(k, None)

        win_start, count = _local_buckets.get(key, (now, 0))
        if win_start + window_seconds <= now:
            win_start, count = now, 1
        else:
            count += 1
        _local_buckets[key] = (win_start, count)
        retry_after = max(1, math.ceil((win_start + window_seconds) - now))
        return count <= limit, max(limit - count, 0), retry_after


def _consume_supabase(user_key: str, bucket: str, limit: int, window_seconds: int) -> tuple[bool, int, int] | None:
    supabase_url = get_supabase_url()
    service_key = get_supabase_service_role_key()
    if not (supabase_url and service_key):
        return None

    url = f"{supabase_url}/rest/v1/rpc/consume_rate_limit"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "p_user_key": user_key[:120],
        "p_bucket": bucket[:80],
        "p_limit": limit,
        "p_window_seconds": window_seconds,
    }
    try:
        res = httpx.post(url, headers=headers, json=payload, timeout=5.0)
        res.raise_for_status()
        data = res.json()
        row = data[0] if isinstance(data, list) and data else (data if isinstance(data, dict) else None)
        if not row or "allowed" not in row:
            return None
        reset_raw = str(row.get("reset_at") or "")
        retry_after = window_seconds
        if reset_raw:
            try:
                reset_dt = datetime.fromisoformat(reset_raw.replace("Z", "+00:00"))
                retry_after = max(1, math.ceil((reset_dt - datetime.now(timezone.utc)).total_seconds()))
            except ValueError:
                pass
        return bool(row["allowed"]), int(row.get("remaining", 0)), retry_after
    except (httpx.HTTPError, ValueError, KeyError, IndexError) as exc:
        logger.warning("Supabase rate_limit RPC unavailable for bucket=%s; using local fallback: %s", bucket, exc)
        return None


def enforce_rate_limit(
    user_key: str,
    bucket: str,
    limit: int,
    window_seconds: int,
) -> tuple[int, int]:
    """Check and consume 1 request token. Raises HTTP 429 when quota is exhausted."""
    res = _consume_supabase(user_key, bucket, limit, window_seconds)
    if res is None:
        res = _consume_local(user_key, bucket, limit, window_seconds)
    allowed, remaining, retry_after = res
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded for {bucket.replace('_', ' ')}. Try again in {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )
    return remaining, retry_after
