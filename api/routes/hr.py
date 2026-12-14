"""Phase 6: Student job board, opt-in applications, and verified HR workspace routes."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user, require_roles
from core.career.applicant_ranker import DECISION_POLICY, rank_applicant
from core.rate_limit import enforce_rate_limit
from core.supabase_client import rest_request

router = APIRouter(prefix="/api", tags=["hr-workspace"])


class CreateJobBody(BaseModel):
    company_name: str = Field(..., min_length=1, max_length=120)
    title: str = Field(..., min_length=2, max_length=140)
    description: str = Field(..., min_length=10, max_length=8000)
    location: str = Field("Remote", max_length=120)
    work_mode: str = Field("remote", pattern="^(remote|hybrid|onsite)$")
    salary_range: str = Field("", max_length=80)
    required_skills: list[str] = Field(default_factory=list, max_length=25)
    min_cgpa: float | None = Field(None, ge=0.0, le=10.0)
    status: str = Field("open", pattern="^(draft|open|closed)$")


class UpdateJobStatusBody(BaseModel):
    status: str = Field(..., pattern="^(draft|open|closed)$")


class ApplyJobBody(BaseModel):
    resume_id: uuid.UUID | None = None
    cover_note: str = Field("", max_length=1500)


class ApplicationStatusBody(BaseModel):
    status: str = Field(..., pattern="^(applied|reviewing|shortlisted|interview|offer|rejected)$")


class PrivateNoteBody(BaseModel):
    note: str = Field(..., min_length=1, max_length=2000)


@router.get("/career/jobs")
def list_open_jobs(user: AuthUser = Depends(get_current_user)):
    """Student/user job board listing open postings with DEMO tags clearly preserved."""
    jobs = rest_request(
        "GET",
        "job_postings",
        access_token=user.access_token,
        params={"status": "eq.open", "select": "*", "order": "created_at.desc", "limit": "100"},
    ) or []
    my_apps = rest_request(
        "GET",
        "applications",
        access_token=user.access_token,
        params={"student_id": f"eq.{user.user_id}", "select": "id,job_id,status,match_score,opted_in_at"},
    ) or []
    app_by_job = {a["job_id"]: a for a in my_apps}
    for j in jobs:
        j["my_application"] = app_by_job.get(j["id"])
    return {"jobs": jobs, "decision_policy": DECISION_POLICY}


@router.post("/career/jobs/{job_id}/apply")
def apply_to_job(job_id: uuid.UUID, payload: ApplyJobBody, user: AuthUser = Depends(get_current_user)):
    """Opt-in student application computing an explainable, bias-free score from structured profile fields."""
    enforce_rate_limit(f"user:{user.user_id}", "job_apply", limit=30, window_seconds=3600)
    jobs = rest_request(
        "GET",
        "job_postings",
        access_token=user.access_token,
        params={"id": f"eq.{job_id}", "status": "eq.open", "select": "*"},
    ) or []
    if not jobs:
        raise HTTPException(status_code=404, detail="Open job posting not found.")
    job = jobs[0]

    skills_rows = rest_request("GET", "student_skills", access_token=user.access_token, params={"user_id": f"eq.{user.user_id}", "select": "skill_name"}) or []
    proj_rows = rest_request("GET", "student_projects", access_token=user.access_token, params={"user_id": f"eq.{user.user_id}", "select": "title,description,tech_stack"}) or []
    cert_rows = rest_request("GET", "student_certificates", access_token=user.access_token, params={"user_id": f"eq.{user.user_id}", "select": "title,issuer"}) or []
    sp_rows = rest_request("GET", "student_profiles", access_token=user.access_token, params={"user_id": f"eq.{user.user_id}", "select": "cgpa"}) or []
    resume_text = ""
    if payload.resume_id:
        r_rows = rest_request("GET", "resumes", access_token=user.access_token, params={"id": f"eq.{payload.resume_id}", "user_id": f"eq.{user.user_id}", "select": "id,extracted_text_redacted"}) or []
        if not r_rows:
            raise HTTPException(status_code=404, detail="Selected resume not found.")
        resume_text = str(r_rows[0].get("extracted_text_redacted") or "")

    ranked = rank_applicant(
        job,
        {
            "skills": [r["skill_name"] for r in skills_rows],
            "projects": proj_rows,
            "certificates": cert_rows,
            "cgpa": sp_rows[0].get("cgpa") if sp_rows else None,
            "resume_text": resume_text,
        },
    )

    inserted = rest_request(
        "POST",
        "applications",
        access_token=user.access_token,
        json_body={
            "job_id": str(job_id),
            "student_id": user.user_id,
            "resume_id": str(payload.resume_id) if payload.resume_id else None,
            "cover_note": payload.cover_note.strip(),
            "status": "applied",
            "match_score": ranked["score"],
            "match_reasons_json": ranked["reasons"],
        },
        prefer="return=representation",
    )
    app_row = inserted[0] if isinstance(inserted, list) and inserted else inserted
    return {"application": app_row, "ranking": ranked}


@router.get("/career/applications/me")
def list_my_applications(user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "applications",
        access_token=user.access_token,
        params={
            "student_id": f"eq.{user.user_id}",
            "select": "id,job_id,status,match_score,match_reasons_json,opted_in_at,updated_at,job_postings(title,company_name,location,work_mode,is_demo)",
            "order": "opted_in_at.desc",
        },
    ) or []
    return {"applications": rows}


@router.post("/career/applications/{app_id}/withdraw")
def withdraw_application(app_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "PATCH",
        "applications",
        access_token=user.access_token,
        params={"id": f"eq.{app_id}", "student_id": f"eq.{user.user_id}"},
        json_body={"status": "withdrawn"},
        prefer="return=representation",
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Application not found.")
    return {"application": rows[0]}


# --- Verified HR Workspace ---
@router.get("/hr/jobs")
def hr_list_jobs(user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True))):
    params = {"select": "*", "order": "created_at.desc"}
    if user.role != "admin":
        params["hr_user_id"] = f"eq.{user.user_id}"
    rows = rest_request("GET", "job_postings", access_token=user.access_token, params=params) or []
    return {"jobs": rows, "decision_policy": DECISION_POLICY}


@router.post("/hr/jobs")
def hr_create_job(
    payload: CreateJobBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    enforce_rate_limit(f"user:{user.user_id}", "hr_post_job", limit=20, window_seconds=3600)
    skills = sorted({s.strip().lower() for s in payload.required_skills if s and s.strip()})
    rows = rest_request(
        "POST",
        "job_postings",
        access_token=user.access_token,
        json_body={
            "hr_user_id": user.user_id,
            "company_name": payload.company_name.strip(),
            "title": payload.title.strip(),
            "description": payload.description.strip(),
            "location": payload.location.strip(),
            "work_mode": payload.work_mode,
            "salary_range": payload.salary_range.strip(),
            "required_skills": skills,
            "min_cgpa": payload.min_cgpa,
            "is_demo": False,
            "status": payload.status,
        },
        prefer="return=representation",
    )
    return {"job": rows[0] if isinstance(rows, list) and rows else rows}


@router.patch("/hr/jobs/{job_id}")
def hr_update_job_status(
    job_id: uuid.UUID,
    payload: UpdateJobStatusBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    params = {"id": f"eq.{job_id}"}
    if user.role != "admin":
        params["hr_user_id"] = f"eq.{user.user_id}"
    rows = rest_request(
        "PATCH",
        "job_postings",
        access_token=user.access_token,
        params=params,
        json_body={"status": payload.status},
        prefer="return=representation",
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Job posting not found.")
    return {"job": rows[0]}


@router.get("/hr/jobs/{job_id}/applicants")
def hr_list_applicants(
    job_id: uuid.UUID,
    status: str = Query("", pattern="^(|applied|reviewing|shortlisted|interview|offer|rejected|withdrawn)$"),
    min_score: int = Query(0, ge=0, le=100),
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    params: dict[str, str] = {
        "job_id": f"eq.{job_id}",
        "match_score": f"gte.{min_score}",
        "select": "id,student_id,status,match_score,match_reasons_json,cover_note,opted_in_at,updated_at",
        "order": "match_score.desc,opted_in_at.asc",
    }
    if status:
        params["status"] = f"eq.{status}"
    apps = rest_request("GET", "applications", access_token=user.access_token, params=params) or []

    # Attach HR private notes (invisible to students via RLS).
    if apps:
        app_ids = ",".join(a["id"] for a in apps)
        notes = rest_request(
            "GET",
            "hr_private_notes",
            access_token=user.access_token,
            params={"application_id": f"in.({app_ids})", "select": "id,application_id,note,created_at", "order": "created_at.desc"},
        ) or []
        by_app: dict[str, list] = {}
        for n in notes:
            by_app.setdefault(n["application_id"], []).append(n)
        for a in apps:
            a["private_notes"] = by_app.get(a["id"], [])

    return {"applicants": apps, "decision_policy": DECISION_POLICY}


@router.patch("/hr/applications/{app_id}/status")
def hr_update_application_status(
    app_id: uuid.UUID,
    payload: ApplicationStatusBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    existing = rest_request(
        "GET",
        "applications",
        access_token=user.access_token,
        params={"id": f"eq.{app_id}", "select": "id,status"},
    ) or []
    if not existing:
        raise HTTPException(status_code=404, detail="Application not found.")
    old_status = existing[0]["status"]
    rows = rest_request(
        "PATCH",
        "applications",
        access_token=user.access_token,
        params={"id": f"eq.{app_id}"},
        json_body={"status": payload.status},
        prefer="return=representation",
    ) or []
    rest_request(
        "POST",
        "application_events",
        access_token=user.access_token,
        json_body={
            "application_id": str(app_id),
            "actor_id": user.user_id,
            "from_status": old_status,
            "to_status": payload.status,
        },
    )
    return {"application": rows[0] if rows else None}


@router.post("/hr/applications/{app_id}/notes")
def hr_add_private_note(
    app_id: uuid.UUID,
    payload: PrivateNoteBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    rows = rest_request(
        "POST",
        "hr_private_notes",
        access_token=user.access_token,
        json_body={
            "application_id": str(app_id),
            "hr_user_id": user.user_id,
            "note": payload.note.strip(),
        },
        prefer="return=representation",
    )
    return {"note": rows[0] if isinstance(rows, list) and rows else rows}
