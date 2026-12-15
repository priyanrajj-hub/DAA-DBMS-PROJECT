"""Supabase JWT verification (JWKS ES256/RS256 + optional HS256 fallback) and RBAC dependencies."""
from __future__ import annotations

import os
import sqlite3
import threading
import time
import uuid
from dataclasses import dataclass
from typing import Any, Callable

import httpx
import jwt
from fastapi import HTTPException, Request

from core.config import (
    get_auth_mode,
    get_supabase_anon_key,
    get_supabase_service_role_key,
    get_supabase_url,
)
from core.security import require_admin_if_locked

_ALLOWED_ALGS = {"ES256", "RS256", "HS256"}
_JWKS_TTL_SECONDS = 600.0
_jwks_lock = threading.Lock()
_jwks_cache: dict[str, tuple[float, dict[str, Any]]] = {}


@dataclass(frozen=True)
class AuthUser:
    user_id: str
    email: str | None
    role: str
    hr_status: str
    full_name: str
    company_name: str
    headline: str
    portfolio_url: str
    github_url: str
    email_visible: bool
    ai_consent: bool
    ai_consent_at: str | None
    access_token: str

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "id": self.user_id,
            "email": self.email,
            "role": self.role,
            "hr_status": self.hr_status,
            "full_name": self.full_name,
            "company_name": self.company_name,
            "headline": self.headline,
            "portfolio_url": self.portfolio_url,
            "github_url": self.github_url,
            "email_visible": self.email_visible,
            "ai_consent": self.ai_consent,
            "ai_consent_at": self.ai_consent_at,
        }


def clear_jwks_cache() -> None:
    with _jwks_lock:
        _jwks_cache.clear()


def _extract_bearer_token(request: Request | None) -> str | None:
    if request is None:
        return None
    auth = request.headers.get("authorization", "")
    if not auth:
        return None
    parts = auth.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    return token or None


def _fetch_jwks(supabase_url: str, force_refresh: bool = False) -> dict[str, Any]:
    now = time.monotonic()
    with _jwks_lock:
        cached = _jwks_cache.get(supabase_url)
        if not force_refresh and cached and (now - cached[0]) < _JWKS_TTL_SECONDS:
            return cached[1]

    jwks_url = f"{supabase_url}/auth/v1/.well-known/jwks.json"
    try:
        res = httpx.get(jwks_url, timeout=8.0)
        res.raise_for_status()
        jwks = res.json()
        if not isinstance(jwks, dict) or not isinstance(jwks.get("keys"), list):
            raise ValueError("Malformed JWKS payload.")
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to fetch Supabase signing keys to verify token.",
        ) from exc

    with _jwks_lock:
        _jwks_cache[supabase_url] = (now, jwks)
    return jwks


def _find_jwk_for_kid(jwks: dict[str, Any], kid: str | None) -> dict[str, Any] | None:
    keys = jwks.get("keys", [])
    if kid:
        for k in keys:
            if isinstance(k, dict) and k.get("kid") == kid:
                return k
        return None
    if len(keys) == 1 and isinstance(keys[0], dict):
        return keys[0]
    return None


def verify_supabase_jwt(token: str) -> dict[str, Any]:
    """Verify a Supabase Auth JWT signature, algorithm, audience, issuer, and expiry."""
    supabase_url = get_supabase_url()
    if not supabase_url:
        raise HTTPException(
            status_code=503,
            detail="Supabase authentication is not configured (missing SUPABASE_URL).",
        )

    try:
        header = jwt.get_unverified_header(token)
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=401, detail="Malformed bearer token.") from exc

    alg = str(header.get("alg") or "")
    if alg not in _ALLOWED_ALGS:
        raise HTTPException(status_code=401, detail=f"Unsupported token algorithm '{alg}'.")

    expected_issuer = f"{supabase_url}/auth/v1"
    decode_options = {"require": ["exp", "sub", "aud"]}

    try:
        if alg == "HS256":
            secret = os.environ.get("SUPABASE_JWT_SECRET", "").strip()
            if not secret:
                raise HTTPException(
                    status_code=503,
                    detail="HS256 token rejected: SUPABASE_JWT_SECRET is not configured.",
                )
            claims = jwt.decode(
                token,
                secret,
                algorithms=["HS256"],
                audience="authenticated",
                issuer=expected_issuer,
                leeway=10,
                options=decode_options,
            )
        else:
            kid = header.get("kid")
            jwks = _fetch_jwks(supabase_url, force_refresh=False)
            jwk_dict = _find_jwk_for_kid(jwks, kid)
            if jwk_dict is None:
                jwks = _fetch_jwks(supabase_url, force_refresh=True)
                jwk_dict = _find_jwk_for_kid(jwks, kid)
            if jwk_dict is None:
                raise HTTPException(status_code=401, detail="Unknown signing key ID in token.")

            signing_key = jwt.PyJWK.from_dict(jwk_dict).key
            claims = jwt.decode(
                token,
                signing_key,
                algorithms=[alg],
                audience="authenticated",
                issuer=expected_issuer,
                leeway=10,
                options=decode_options,
            )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(status_code=401, detail="Session token has expired. Sign in again.") from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(status_code=401, detail="Invalid authentication token.") from exc

    sub = str(claims.get("sub") or "")
    try:
        uuid.UUID(sub)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Invalid token subject identifier.") from exc

    return claims


def _load_profile(user_id: str, access_token: str) -> dict[str, Any]:
    """Load authoritative role and profile fields from public.profiles (never trust JWT metadata)."""
    supabase_url = get_supabase_url()
    anon_key = get_supabase_anon_key()
    service_key = get_supabase_service_role_key()

    if anon_key:
        headers = {
            "apikey": anon_key,
            "Authorization": f"Bearer {access_token}",
        }
    elif service_key:
        headers = {
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
        }
    else:
        raise HTTPException(
            status_code=503,
            detail="Supabase API key is not configured (set SUPABASE_ANON_KEY).",
        )

    url = f"{supabase_url}/rest/v1/profiles"
    params = {
        "id": f"eq.{user_id}",
        "select": "id,role,hr_status,full_name,company_name,headline,portfolio_url,github_url,email_visible,ai_consent,ai_consent_at",
    }
    try:
        res = httpx.get(url, headers=headers, params=params, timeout=8.0)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Unable to load user profile.") from exc

    if res.status_code in (401, 403):
        raise HTTPException(status_code=401, detail="Supabase rejected the session token.")
    if res.status_code != 200:
        raise HTTPException(status_code=503, detail="Failed to query user profile.")

    rows = res.json()
    if not isinstance(rows, list) or not rows:
        raise HTTPException(status_code=403, detail="User profile not found. Complete profile setup first.")
    return rows[0]


def get_current_user(request: Request) -> AuthUser:
    """Require a valid Supabase Bearer JWT and return the user with authoritative DB role."""
    token = _extract_bearer_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="Authentication required. Provide a valid Bearer token.")
    claims = verify_supabase_jwt(token)
    user_id = str(claims["sub"])
    profile = _load_profile(user_id, token)

    role = str(profile.get("role") or "student")
    if role not in {"student", "hr", "admin"}:
        raise HTTPException(status_code=403, detail="Invalid account role.")

    return AuthUser(
        user_id=user_id,
        email=str(claims.get("email")) if claims.get("email") else None,
        role=role,
        hr_status=str(profile.get("hr_status") or "none"),
        full_name=str(profile.get("full_name") or ""),
        company_name=str(profile.get("company_name") or ""),
        headline=str(profile.get("headline") or ""),
        portfolio_url=str(profile.get("portfolio_url") or ""),
        github_url=str(profile.get("github_url") or ""),
        email_visible=bool(profile.get("email_visible", False)),
        ai_consent=bool(profile.get("ai_consent", False)),
        ai_consent_at=profile.get("ai_consent_at"),
        access_token=token,
    )


def require_roles(
    *allowed_roles: str,
    require_verified_hr: bool = False,
) -> Callable[[Request], AuthUser]:
    """Build a FastAPI dependency enforcing role membership and optional HR verification."""

    def _dependency(request: Request) -> AuthUser:
        user = get_current_user(request)
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail=f"Forbidden: requires one of role(s) {', '.join(allowed_roles)}.",
            )
        if require_verified_hr and user.role == "hr" and user.hr_status != "verified":
            raise HTTPException(
                status_code=403,
                detail="HR account verification is pending admin approval.",
            )
        return user

    return _dependency


def authorize_core_endpoint(
    request: Request,
    conn: sqlite3.Connection | None = None,
    *,
    allowed_roles: tuple[str, ...] = ("admin",),
    enforce_pin_in_local_demo: bool = True,
) -> str:
    """Protect existing AllocIQ core endpoints cleanly across both auth modes.

    - AUTH_MODE=supabase (forced automatically on Vercel): requires a verified Supabase JWT
      whose profile role is in `allowed_roles`. Fails closed (401/403/503).
    - AUTH_MODE=local_demo (local dev / offline viva / existing tests): preserves the
      existing Officer PIN lock behavior when `enforce_pin_in_local_demo=True`.
    """
    if get_auth_mode() == "supabase":
        user = get_current_user(request)
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail=f"Forbidden: requires {', '.join(allowed_roles)} role.",
            )
        return f"{user.role}:{user.user_id}"

    if enforce_pin_in_local_demo and conn is not None:
        return require_admin_if_locked(request, conn)
    return "local_demo"
