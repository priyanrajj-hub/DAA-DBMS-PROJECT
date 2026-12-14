"""Shared Supabase PostgREST, Storage, and Admin REST helpers (server-only service role)."""
from __future__ import annotations

from typing import Any

import httpx
from fastapi import HTTPException

from core.config import (
    get_supabase_anon_key,
    get_supabase_service_role_key,
    get_supabase_url,
)


def require_supabase_config(*, require_service_role: bool = False) -> tuple[str, str]:
    url = get_supabase_url()
    anon = get_supabase_anon_key()
    srv = get_supabase_service_role_key()
    if not url:
        raise HTTPException(status_code=503, detail="Supabase is not configured (missing SUPABASE_URL).")
    if require_service_role:
        if not srv:
            raise HTTPException(
                status_code=503,
                detail="Server Supabase credentials missing (set SUPABASE_SERVICE_ROLE_KEY).",
            )
        return url, srv
    if not (anon or srv):
        raise HTTPException(status_code=503, detail="Supabase API key is not configured.")
    return url, anon or srv


def user_headers(access_token: str, *, prefer: str | None = None, content_type: str | None = "application/json") -> dict[str, str]:
    _, key = require_supabase_config()
    hdrs = {
        "apikey": key,
        "Authorization": f"Bearer {access_token}",
    }
    if content_type:
        hdrs["Content-Type"] = content_type
    if prefer:
        hdrs["Prefer"] = prefer
    return hdrs


def service_headers(*, prefer: str | None = None, content_type: str | None = "application/json") -> dict[str, str]:
    _, srv = require_supabase_config(require_service_role=True)
    hdrs = {
        "apikey": srv,
        "Authorization": f"Bearer {srv}",
    }
    if content_type:
        hdrs["Content-Type"] = content_type
    if prefer:
        hdrs["Prefer"] = prefer
    return hdrs


def _extract_pg_error(res: httpx.Response, fallback: str) -> str:
    try:
        body = res.json()
        if isinstance(body, dict):
            msg = body.get("message") or body.get("error_description") or body.get("error")
            if msg:
                return str(msg)[:240]
    except ValueError:
        pass
    return fallback


def rest_request(
    method: str,
    path: str,
    *,
    access_token: str | None = None,
    use_service_role: bool = False,
    params: dict[str, Any] | None = None,
    json_body: Any = None,
    prefer: str | None = None,
    timeout: float = 10.0,
) -> Any:
    url, _ = require_supabase_config(require_service_role=use_service_role)
    headers = (
        service_headers(prefer=prefer)
        if use_service_role
        else user_headers(access_token or "", prefer=prefer)
    )
    try:
        res = httpx.request(
            method,
            f"{url}/rest/v1/{path.lstrip('/')}",
            headers=headers,
            params=params,
            json=json_body,
            timeout=timeout,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Database service temporarily unavailable.") from exc

    if res.status_code >= 400:
        status = res.status_code if res.status_code in (400, 401, 403, 404, 409, 422) else 503
        raise HTTPException(status_code=status, detail=_extract_pg_error(res, "Database operation failed."))

    if not res.content:
        return None
    try:
        return res.json()
    except ValueError:
        return None


def storage_upload(
    bucket: str,
    object_path: str,
    data: bytes,
    content_type: str,
    *,
    access_token: str,
) -> None:
    url, key = require_supabase_config()
    try:
        res = httpx.post(
            f"{url}/storage/v1/object/{bucket}/{object_path}",
            headers={
                "apikey": key,
                "Authorization": f"Bearer {access_token}",
                "Content-Type": content_type,
                "x-upsert": "true",
            },
            content=data,
            timeout=20.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Storage upload failed.") from exc
    if res.status_code >= 400:
        raise HTTPException(status_code=502, detail=_extract_pg_error(res, "Storage upload rejected."))


def storage_signed_url(
    bucket: str,
    object_path: str,
    *,
    access_token: str,
    expires_in: int = 60,
) -> str:
    url, key = require_supabase_config()
    try:
        res = httpx.post(
            f"{url}/storage/v1/object/sign/{bucket}/{object_path}",
            headers={
                "apikey": key,
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
            },
            json={"expiresIn": expires_in},
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Unable to sign download URL.") from exc
    if res.status_code >= 400:
        raise HTTPException(status_code=404 if res.status_code == 404 else 502, detail="Could not sign file URL.")
    data = res.json()
    signed = data.get("signedURL") or data.get("signedUrl") or ""
    if signed.startswith("http"):
        return signed
    return f"{url}/storage/v1{signed if signed.startswith('/') else '/' + signed}"


def storage_delete(
    bucket: str,
    object_paths: list[str],
    *,
    access_token: str | None = None,
    use_service_role: bool = False,
) -> None:
    if not object_paths:
        return
    url, _ = require_supabase_config(require_service_role=use_service_role)
    headers = (
        service_headers()
        if use_service_role
        else user_headers(access_token or "")
    )
    try:
        httpx.request(
            "DELETE",
            f"{url}/storage/v1/object/{bucket}",
            headers=headers,
            json={"prefixes": object_paths},
            timeout=15.0,
        )
    except httpx.HTTPError:
        pass


def storage_list_prefix(bucket: str, prefix: str, *, use_service_role: bool = True) -> list[str]:
    url, _ = require_supabase_config(require_service_role=use_service_role)
    headers = service_headers()
    try:
        res = httpx.post(
            f"{url}/storage/v1/object/list/{bucket}",
            headers=headers,
            json={"prefix": prefix, "limit": 1000},
            timeout=10.0,
        )
        if res.status_code != 200:
            return []
        items = res.json()
        if not isinstance(items, list):
            return []
        return [f"{prefix.rstrip('/')}/{it['name']}" for it in items if isinstance(it, dict) and it.get("name")]
    except httpx.HTTPError:
        return []


def admin_delete_auth_user(user_id: str) -> None:
    url, _ = require_supabase_config(require_service_role=True)
    headers = service_headers()
    try:
        res = httpx.delete(
            f"{url}/auth/v1/admin/users/{user_id}",
            headers=headers,
            timeout=15.0,
        )
        if res.status_code >= 400 and res.status_code != 404:
            raise HTTPException(status_code=502, detail=_extract_pg_error(res, "Failed to remove auth account."))
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Auth deletion service unavailable.") from exc
