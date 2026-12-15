"""Phase 4: Skill gap analysis & trackable weekly learning roadmaps."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user
from core.career.ats_scorer import find_skills
from core.career.market_data import build_weekly_plan, compute_skill_gaps
from core.rate_limit import enforce_rate_limit
from core.supabase_client import rest_request

router = APIRouter(prefix="/api/career", tags=["skill-roadmap"])


class CreateRoadmapBody(BaseModel):
    target_role: str = Field("software developer", min_length=2, max_length=80)
    weeks: int = Field(6, ge=2, le=12)


class UpdateTaskStatusBody(BaseModel):
    status: str = Field(..., pattern="^(todo|in_progress|done)$")


def _load_user_skills(user: AuthUser) -> set[str]:
    found: set[str] = set()
    try:
        rows = rest_request(
            "GET",
            "student_skills",
            access_token=user.access_token,
            params={"user_id": f"eq.{user.user_id}", "select": "skill_name"},
        ) or []
        for r in rows:
            s = str(r.get("skill_name") or "").strip().lower()
            if s:
                found.add(s)
    except HTTPException:
        pass
    try:
        resumes = rest_request(
            "GET",
            "resumes",
            access_token=user.access_token,
            params={
                "user_id": f"eq.{user.user_id}",
                "is_active": "eq.true",
                "select": "extracted_text_redacted",
                "limit": "1",
            },
        ) or []
        if resumes:
            found.update(find_skills(str(resumes[0].get("extracted_text_redacted") or "")))
    except HTTPException:
        pass
    return found


@router.get("/gaps")
def get_skill_gaps(
    role: str = Query("software developer", min_length=2, max_length=80),
    user: AuthUser = Depends(get_current_user),
):
    """Compute ranked skill gaps using Remotive, O*NET subset, ESCO, and optional Adzuna India."""
    enforce_rate_limit(f"user:{user.user_id}", "career_gaps", limit=20, window_seconds=3600)
    user_skills = _load_user_skills(user)
    return compute_skill_gaps(role, user_skills)


@router.post("/roadmap")
def create_roadmap(payload: CreateRoadmapBody, user: AuthUser = Depends(get_current_user)):
    """Generate and persist a week-by-week learning roadmap from current skill gaps."""
    enforce_rate_limit(f"user:{user.user_id}", "career_roadmap_create", limit=10, window_seconds=3600)
    user_skills = _load_user_skills(user)
    analysis = compute_skill_gaps(payload.target_role, user_skills)
    tasks_spec = build_weekly_plan(analysis["gaps"], weeks=payload.weeks)

    rm_rows = rest_request(
        "POST",
        "skill_roadmaps",
        access_token=user.access_token,
        json_body={
            "user_id": user.user_id,
            "target_role": analysis["target_role"][:80],
            "sample_size": analysis["sample_size"],
            "sources_json": analysis["attributions"],
            "gaps_json": analysis["gaps"],
        },
        prefer="return=representation",
    )
    roadmap = rm_rows[0] if isinstance(rm_rows, list) and rm_rows else rm_rows
    roadmap_id = roadmap["id"]

    created_tasks = []
    if tasks_spec:
        body = [{"roadmap_id": roadmap_id, "user_id": user.user_id, **t} for t in tasks_spec]
        created_tasks = rest_request(
            "POST",
            "roadmap_tasks",
            access_token=user.access_token,
            json_body=body,
            prefer="return=representation",
        ) or []

    return {"roadmap": roadmap, "tasks": created_tasks, "analysis": analysis}


@router.get("/roadmap")
def list_roadmaps(user: AuthUser = Depends(get_current_user)):
    """Return user's saved roadmaps and tasks with completion progress."""
    roadmaps = rest_request(
        "GET",
        "skill_roadmaps",
        access_token=user.access_token,
        params={"user_id": f"eq.{user.user_id}", "select": "*", "order": "created_at.desc", "limit": "10"},
    ) or []
    tasks = rest_request(
        "GET",
        "roadmap_tasks",
        access_token=user.access_token,
        params={"user_id": f"eq.{user.user_id}", "select": "*", "order": "week_no.asc,skill.asc"},
    ) or []
    by_rm: dict[str, list] = {}
    for t in tasks:
        by_rm.setdefault(t["roadmap_id"], []).append(t)
    for rm in roadmaps:
        rm_tasks = by_rm.get(rm["id"], [])
        done = sum(1 for t in rm_tasks if t["status"] == "done")
        rm["tasks"] = rm_tasks
        rm["progress_pct"] = round(100 * done / len(rm_tasks)) if rm_tasks else 0
    return {"roadmaps": roadmaps}


@router.patch("/roadmap/tasks/{task_id}")
def update_task_status(
    task_id: uuid.UUID,
    payload: UpdateTaskStatusBody,
    user: AuthUser = Depends(get_current_user),
):
    completed_at = datetime.now(timezone.utc).isoformat() if payload.status == "done" else None
    rows = rest_request(
        "PATCH",
        "roadmap_tasks",
        access_token=user.access_token,
        params={"id": f"eq.{task_id}", "user_id": f"eq.{user.user_id}"},
        json_body={"status": payload.status, "completed_at": completed_at},
        prefer="return=representation",
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Roadmap task not found.")
    return {"task": rows[0]}


@router.delete("/roadmap/{roadmap_id}")
def delete_roadmap(roadmap_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request(
        "DELETE",
        "skill_roadmaps",
        access_token=user.access_token,
        params={"id": f"eq.{roadmap_id}", "user_id": f"eq.{user.user_id}"},
    )
    return {"status": "deleted"}
