"""Problem 14.008: Anonymized Student Placement Interview Experience Repository & RAG Preparation Assistant routes."""
from __future__ import annotations

import csv
import io
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user, require_roles
from core.career.adaptive_interview import evaluate_answer_rubric
from core.career.interview_repo import (
    anonymize_list,
    anonymize_text,
    build_experience_reports,
    build_rag_prep_answer,
)
from core.rate_limit import enforce_rate_limit
from core.security import sanitize_csv_cell
from core.supabase_client import rest_request

router = APIRouter(prefix="/api", tags=["interview-repository"])
STAFF_ROLES = ("professor", "trainer", "coordinator", "placement_officer", "principal", "admin")


class RoundItem(BaseModel):
    round_name: str = Field(..., min_length=1, max_length=60)
    round_type: str = Field("Technical", max_length=40)
    summary: str = Field("", max_length=600)


class CreateExperienceBody(BaseModel):
    company_name: str = Field(..., min_length=1, max_length=120)
    role_title: str = Field(..., min_length=2, max_length=140)
    department: str = Field("", max_length=60)
    batch_year: int | None = Field(None, ge=2015, le=2035)
    rounds: list[RoundItem] = Field(default_factory=list, max_length=10)
    topics: list[str] = Field(default_factory=list, max_length=20)
    technologies: list[str] = Field(default_factory=list, max_length=20)
    technical_questions: list[str] = Field(default_factory=list, max_length=25)
    hr_questions: list[str] = Field(default_factory=list, max_length=15)
    difficulty: str = Field("medium", pattern="^(easy|medium|hard)$")
    outcome: str = Field("selected", pattern="^(selected|rejected|pending|withdrew)$")
    prep_tips: str = Field("", max_length=4000)
    overall_experience: str = Field("", max_length=4000)
    is_anonymous: bool = True


class UpdateExperienceStatusBody(BaseModel):
    status: str = Field(..., pattern="^(pending|verified|rejected)$")


class AskRepoBody(BaseModel):
    question: str = Field(..., min_length=3, max_length=600)
    company: str = Field("", max_length=120)
    role: str = Field("", max_length=140)
    include_ai: bool = False


@router.get("/experiences")
def list_experiences(
    company: str = Query("", max_length=120),
    role: str = Query("", max_length=140),
    difficulty: str = Query("", pattern="^(|easy|medium|hard)$"),
    q: str = Query("", max_length=120),
    technology: str = Query("", max_length=60),
    topic: str = Query("", max_length=60),
    round_type: str = Query("", max_length=40),
    limit: int = Query(50, ge=1, le=200),
    user: AuthUser = Depends(get_current_user),
):
    """Search verified, anonymized interview experiences (never exposes author_id)."""
    rows = rest_request(
        "POST",
        "rpc/list_verified_experiences",
        access_token=user.access_token,
        json_body={
            "p_company": company.strip(),
            "p_role": role.strip(),
            "p_difficulty": difficulty,
            "p_search": q.strip(),
            "p_limit": limit,
        },
    ) or []

    tech_low = technology.strip().lower()
    topic_low = topic.strip().lower()
    round_low = round_type.strip().lower()
    filtered = []
    for r in rows:
        if tech_low and not any(tech_low in str(t).lower() for t in (r.get("technologies") or [])):
            continue
        if topic_low and not any(topic_low in str(t).lower() for t in (r.get("topics") or [])):
            continue
        if round_low and not any(round_low in str(rd.get("round_type") or "").lower() or round_low in str(rd.get("round_name") or "").lower() for rd in (r.get("rounds_json") or []) if isinstance(rd, dict)):
            continue
        filtered.append(r)
    return {"experiences": filtered, "count": len(filtered)}


@router.get("/experiences/mine")
def list_my_experiences(user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "interview_experiences",
        access_token=user.access_token,
        params={
            "author_id": f"eq.{user.user_id}",
            "select": "id,company_name,role_title,department,batch_year,difficulty,outcome,status,is_anonymous,created_at",
            "order": "created_at.desc",
        },
    ) or []
    return {"experiences": rows}


@router.post("/experiences")
def submit_experience(payload: CreateExperienceBody, user: AuthUser = Depends(get_current_user)):
    """Submit a structured interview experience (PII scrubbed & queued for staff verification)."""
    enforce_rate_limit(f"user:{user.user_id}", "exp_submit", limit=20, window_seconds=3600)
    is_staff = user.role in STAFF_ROLES
    rounds_clean = [
        {
            "round_name": anonymize_text(r.round_name)[:60],
            "round_type": anonymize_text(r.round_type)[:40],
            "summary": anonymize_text(r.summary)[:600],
        }
        for r in payload.rounds
    ]
    rows = rest_request(
        "POST",
        "interview_experiences",
        access_token=user.access_token,
        json_body={
            "author_id": user.user_id,
            "company_name": anonymize_text(payload.company_name)[:120],
            "role_title": anonymize_text(payload.role_title)[:140],
            "department": payload.department.strip()[:60],
            "batch_year": payload.batch_year,
            "rounds_json": rounds_clean,
            "topics": anonymize_list(payload.topics, max_items=20, max_len=60),
            "technologies": [t.lower() for t in anonymize_list(payload.technologies, max_items=20, max_len=40)],
            "technical_questions": anonymize_list(payload.technical_questions, max_items=25, max_len=500),
            "hr_questions": anonymize_list(payload.hr_questions, max_items=15, max_len=500),
            "difficulty": payload.difficulty,
            "outcome": payload.outcome,
            "prep_tips": anonymize_text(payload.prep_tips)[:4000],
            "overall_experience": anonymize_text(payload.overall_experience)[:4000],
            "is_anonymous": True if payload.is_anonymous else False,
            "status": "verified" if is_staff else "pending",
        },
        prefer="return=representation",
    )
    created = rows[0] if isinstance(rows, list) and rows else rows
    if isinstance(created, dict):
        created.pop("author_id", None)
    return {"experience": created, "message": "Published to repository." if is_staff else "Submitted for placement staff verification (PII automatically anonymized)."}


@router.delete("/experiences/{exp_id}")
def delete_experience(exp_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request(
        "DELETE",
        "interview_experiences",
        access_token=user.access_token,
        params={"id": f"eq.{exp_id}"},
    )
    return {"status": "deleted"}


@router.post("/experiences/ask")
def ask_preparation_assistant(payload: AskRepoBody, user: AuthUser = Depends(get_current_user)):
    """RAG-grounded AI preparation assistant over verified anonymized interview experiences."""
    enforce_rate_limit(f"user:{user.user_id}", "exp_rag_ask", limit=25, window_seconds=3600)
    rows = rest_request(
        "POST",
        "rpc/list_verified_experiences",
        access_token=user.access_token,
        json_body={
            "p_company": payload.company.strip(),
            "p_role": payload.role.strip(),
            "p_difficulty": "",
            "p_search": "",
            "p_limit": 100,
        },
    ) or []
    return build_rag_prep_answer(
        payload.question,
        rows,
        ai_consent=bool(payload.include_ai and user.ai_consent),
    )


class PracticeEvalBody(BaseModel):
    question: str = Field(..., min_length=5, max_length=600)
    answer_text: str = Field(..., min_length=3, max_length=5000)
    topic: str = Field("interview", max_length=80)
    company: str = Field("", max_length=120)
    role: str = Field("", max_length=140)
    difficulty: str = Field("medium", pattern="^(easy|medium|hard)$")


@router.post("/experiences/practice-eval")
def evaluate_practice_answer(payload: PracticeEvalBody, user: AuthUser = Depends(get_current_user)):
    """Interactive Q&A practice grader: scores student answer to a repository question on the 5-competency BARS rubric."""
    enforce_rate_limit(f"user:{user.user_id}", "exp_practice_eval", limit=40, window_seconds=3600)
    cfg = {
        "company_name": payload.company or "Campus Drive",
        "role_title": payload.role or "Software Engineer",
        "job_description": f"{payload.question} {payload.topic}",
        "required_skills": [payload.topic],
        "knowledge_areas": [payload.topic],
    }
    return evaluate_answer_rubric(
        payload.answer_text,
        topic=payload.topic,
        difficulty=payload.difficulty,
        config=cfg,
        question_text=payload.question,
        ai_consent=user.ai_consent,
    )


# --- Staff Moderation, Analytics & CSV Export ---
@router.get("/staff/experiences")
def staff_list_experiences(
    status: str = Query("", pattern="^(|pending|verified|rejected)$"),
    user: AuthUser = Depends(require_roles(*STAFF_ROLES)),
):
    params: dict[str, str] = {
        "select": "id,company_name,role_title,department,batch_year,difficulty,outcome,status,topics,technologies,technical_questions,hr_questions,is_demo,created_at",
        "order": "created_at.desc",
        "limit": "200",
    }
    if status:
        params["status"] = f"eq.{status}"
    rows = rest_request("GET", "interview_experiences", access_token=user.access_token, params=params) or []
    return {"experiences": rows}


@router.patch("/staff/experiences/{exp_id}/status")
def staff_update_experience_status(
    exp_id: uuid.UUID,
    payload: UpdateExperienceStatusBody,
    user: AuthUser = Depends(require_roles(*STAFF_ROLES)),
):
    rows = rest_request(
        "PATCH",
        "interview_experiences",
        access_token=user.access_token,
        params={"id": f"eq.{exp_id}"},
        json_body={"status": payload.status},
        prefer="return=representation",
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Experience not found.")
    rows[0].pop("author_id", None)
    return {"experience": rows[0]}


@router.get("/staff/experiences/reports")
def staff_experience_reports(user: AuthUser = Depends(require_roles(*STAFF_ROLES))):
    rows = rest_request(
        "GET",
        "interview_experiences",
        access_token=user.access_token,
        params={
            "select": "company_name,role_title,department,difficulty,outcome,status,topics,technologies",
            "limit": "1000",
        },
    ) or []
    return build_experience_reports(rows)


@router.get("/staff/experiences/export.csv")
def staff_export_experiences_csv(user: AuthUser = Depends(require_roles(*STAFF_ROLES))):
    rows = rest_request(
        "GET",
        "interview_experiences",
        access_token=user.access_token,
        params={
            "select": "company_name,role_title,department,batch_year,difficulty,outcome,status,technologies,topics,technical_questions",
            "order": "created_at.desc",
            "limit": "1000",
        },
    ) or []
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Company", "Role", "Department", "Batch", "Difficulty", "Outcome", "Status", "Technologies", "Topics", "Tech Questions Count"])
    for r in rows:
        w.writerow([
            sanitize_csv_cell(r.get("company_name")),
            sanitize_csv_cell(r.get("role_title")),
            sanitize_csv_cell(r.get("department")),
            r.get("batch_year") or "",
            sanitize_csv_cell(r.get("difficulty")),
            sanitize_csv_cell(r.get("outcome")),
            sanitize_csv_cell(r.get("status")),
            sanitize_csv_cell(", ".join(r.get("technologies") or [])),
            sanitize_csv_cell(", ".join(r.get("topics") or [])),
            len(r.get("technical_questions") or []),
        ])
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="interview-experiences-report.csv"'},
    )
