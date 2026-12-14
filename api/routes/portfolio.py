"""Phase 5: GitHub repository and portfolio website review endpoints."""
from __future__ import annotations

import uuid

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user
from core.career.portfolio_reviewer import (
    optional_ai_portfolio_feedback,
    review_github_repo,
    review_portfolio_url,
)
from core.config import get_supabase_anon_key, get_supabase_url
from core.rate_limit import enforce_rate_limit
from core.supabase_client import rest_request

router = APIRouter(prefix="/api/career", tags=["portfolio-review"])


class ReviewUrlBody(BaseModel):
    url: str = Field(..., min_length=8, max_length=300)
    include_ai: bool = False


def _save_review(user: AuthUser, data: dict, ai_feedback: str | None) -> bool:
    if not (get_supabase_url() and get_supabase_anon_key()):
        return False
    try:
        rest_request(
            "POST",
            "portfolio_reviews",
            access_token=user.access_token,
            json_body={
                "user_id": user.user_id,
                "review_type": data["review_type"],
                "target_url": data["target_url"],
                "score": data.get("score"),
                "summary_json": data.get("summary", {}),
                "findings_json": data.get("findings", []),
                "ai_feedback": ai_feedback,
            },
        )
        return True
    except HTTPException:
        return False


@router.post("/review/github")
def analyze_github_repo(payload: ReviewUrlBody, user: AuthUser = Depends(get_current_user)):
    enforce_rate_limit(f"user:{user.user_id}", "review_github", limit=15, window_seconds=3600)
    try:
        data = review_github_repo(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="GitHub API request failed.") from exc

    ai_text = optional_ai_portfolio_feedback(data, user.ai_consent) if payload.include_ai else None
    saved = _save_review(user, data, ai_text)
    data.pop("readme_excerpt", None)
    return {**data, "ai_feedback": ai_text, "saved": saved}


@router.post("/review/portfolio")
def analyze_portfolio_site(payload: ReviewUrlBody, user: AuthUser = Depends(get_current_user)):
    enforce_rate_limit(f"user:{user.user_id}", "review_portfolio", limit=10, window_seconds=3600)
    try:
        data = review_portfolio_url(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    ai_text = optional_ai_portfolio_feedback(data, user.ai_consent) if payload.include_ai else None
    saved = _save_review(user, data, ai_text)
    return {**data, "ai_feedback": ai_text, "saved": saved}


@router.get("/reviews")
def list_portfolio_reviews(user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "portfolio_reviews",
        access_token=user.access_token,
        params={
            "user_id": f"eq.{user.user_id}",
            "select": "id,review_type,target_url,score,summary_json,findings_json,ai_feedback,created_at",
            "order": "created_at.desc",
            "limit": "20",
        },
    ) or []
    return {"reviews": rows}


@router.delete("/reviews/{review_id}")
def delete_portfolio_review(review_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request(
        "DELETE",
        "portfolio_reviews",
        access_token=user.access_token,
        params={"id": f"eq.{review_id}", "user_id": f"eq.{user.user_id}"},
    )
    return {"status": "deleted"}
