"""Admin-only role management and career audit log routes."""
from __future__ import annotations

import uuid

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query

from api.schemas import AdminSetRoleRequest
from core.auth import AuthUser, require_roles
from core.config import get_supabase_anon_key, get_supabase_url
from core.rate_limit import enforce_rate_limit

router = APIRouter(prefix="/api/admin", tags=["admin"])


def _admin_headers(user: AuthUser) -> dict[str, str]:
    anon_key = get_supabase_anon_key()
    if not (get_supabase_url() and anon_key):
        raise HTTPException(status_code=503, detail="Supabase is not configured.")
    return {
        "apikey": anon_key,
        "Authorization": f"Bearer {user.access_token}",
        "Content-Type": "application/json",
    }


@router.get("/users")
def list_users(
    role: str = Query("", pattern="^(|student|hr|trainer|coordinator|placement_officer|professor|principal|admin)$"),
    hr_status: str = Query("", pattern="^(|none|pending|verified|rejected)$"),
    user: AuthUser = Depends(require_roles("admin")),
):
    """List user profiles for admin verification and role governance (RLS enforces admin)."""
    params: dict[str, str] = {
        "select": "id,role,hr_status,full_name,company_name,headline,portfolio_url,github_url,created_at,updated_at",
        "order": "created_at.desc",
        "limit": "200",
    }
    if role:
        params["role"] = f"eq.{role}"
    if hr_status:
        params["hr_status"] = f"eq.{hr_status}"

    try:
        res = httpx.get(
            f"{get_supabase_url()}/rest/v1/profiles",
            headers=_admin_headers(user),
            params=params,
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Unable to load users from Supabase.") from exc

    if res.status_code != 200:
        raise HTTPException(status_code=503 if res.status_code >= 500 else res.status_code, detail="Failed to list users.")
    return {"users": res.json()}


@router.patch("/users/{target_user_id}/role")
def set_user_role(
    target_user_id: uuid.UUID,
    payload: AdminSetRoleRequest,
    user: AuthUser = Depends(require_roles("admin")),
):
    """Grant or revoke hr/admin role via admin_set_user_role RPC (enforced by Postgres + audited)."""
    enforce_rate_limit(f"user:{user.user_id}", "admin_set_role", limit=60, window_seconds=3600)
    if str(target_user_id) == user.user_id and payload.role != "admin":
        raise HTTPException(status_code=400, detail="Admins cannot demote their own account here.")

    try:
        res = httpx.post(
            f"{get_supabase_url()}/rest/v1/rpc/admin_set_user_role",
            headers=_admin_headers(user),
            json={
                "p_target_user": str(target_user_id),
                "p_new_role": payload.role,
                "p_new_hr_status": payload.hr_status,
            },
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Unable to update user role.") from exc

    if res.status_code not in (200, 201):
        detail = "Could not update user role."
        try:
            err = res.json()
            if isinstance(err, dict) and err.get("message"):
                detail = str(err["message"])
        except ValueError:
            pass
        raise HTTPException(status_code=400 if res.status_code < 500 else 503, detail=detail)

    return {"status": "ok", "profile": res.json()}


@router.get("/audit-log")
def get_career_audit_log(user: AuthUser = Depends(require_roles("admin"))):
    """Return recent career RBAC and security audit records (admin only)."""
    try:
        res = httpx.get(
            f"{get_supabase_url()}/rest/v1/career_audit_log",
            headers=_admin_headers(user),
            params={
                "select": "id,actor_id,actor_role,action,entity_type,entity_id,detail,created_at",
                "order": "created_at.desc,id.desc",
                "limit": "150",
            },
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Unable to load audit log.") from exc

    if res.status_code != 200:
        raise HTTPException(status_code=503 if res.status_code >= 500 else res.status_code, detail="Failed to load audit log.")
    return {"logs": res.json()}
