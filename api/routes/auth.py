"""Authenticated career account routes (/api/career/me, HR verification request)."""
from __future__ import annotations

import os

import httpx
from fastapi import APIRouter, Depends, HTTPException

from api.schemas import RequestHrVerificationRequest
from core.auth import AuthUser, get_current_user
from core.config import get_auth_mode, get_supabase_anon_key, get_supabase_url
from core.rate_limit import enforce_rate_limit

router = APIRouter(prefix="/api/career", tags=["career-auth"])


@router.get("/me")
def get_me(user: AuthUser = Depends(get_current_user)):
    """Return the authenticated caller's authoritative profile and feature flags."""
    return {
        "user": user.to_public_dict(),
        "auth_mode": get_auth_mode(),
        "features": {
            "ai_configured": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
            "supabase_configured": bool(get_supabase_url() and get_supabase_anon_key()),
        },
    }


@router.post("/request-hr")
def request_hr_verification(
    payload: RequestHrVerificationRequest,
    user: AuthUser = Depends(get_current_user),
):
    """Allow a student to request HR verification (status becomes 'pending' until admin approves)."""
    enforce_rate_limit(f"user:{user.user_id}", "request_hr", limit=5, window_seconds=3600)
    if user.role != "student":
        raise HTTPException(status_code=400, detail="Only student accounts can request HR verification.")

    supabase_url = get_supabase_url()
    anon_key = get_supabase_anon_key()
    if not (supabase_url and anon_key):
        raise HTTPException(status_code=503, detail="Supabase is not configured.")

    try:
        res = httpx.post(
            f"{supabase_url}/rest/v1/rpc/request_hr_verification",
            headers={
                "apikey": anon_key,
                "Authorization": f"Bearer {user.access_token}",
                "Content-Type": "application/json",
            },
            json={"p_company_name": payload.company_name.strip()},
            timeout=10.0,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=503, detail="Unable to submit HR verification request.") from exc

    if res.status_code not in (200, 201):
        detail = "Could not submit HR verification request."
        try:
            err = res.json()
            if isinstance(err, dict) and err.get("message"):
                detail = str(err["message"])
        except ValueError:
            pass
        raise HTTPException(status_code=400 if res.status_code < 500 else 503, detail=detail)

    return {"status": "ok", "profile": res.json()}
