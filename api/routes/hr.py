"""Phase 6: Student job board, opt-in applications, and verified HR workspace routes."""
from __future__ import annotations

import csv
import io
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user, require_roles
from core.career.applicant_ranker import DECISION_POLICY, rank_applicant
from core.career.candidate_scan import run_live_candidate_scan
from core.career.notifications import create_notification
from core.rate_limit import enforce_rate_limit
from core.security import sanitize_csv_cell
from core.supabase_client import rest_request, storage_signed_url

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
    if job.get("hr_user_id"):
        create_notification(
            user_id=str(job["hr_user_id"]),
            kind="application",
            title=f"New opt-in applicant for {job.get('title', 'role')}",
            body=f"Bias-free fit estimate: {ranked['score']}/100 (human review required).",
            link_page="career",
        )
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
        params={"id": f"eq.{app_id}", "select": "id,status,student_id,job_postings(title)"},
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
    if existing[0].get("student_id"):
        job_title = (existing[0].get("job_postings") or {}).get("title") or "your application"
        create_notification(
            user_id=str(existing[0]["student_id"]),
            kind="application_status",
            title=f"Status updated: {payload.status}",
            body=f"Updated for {job_title} by HR.",
            link_page="career",
        )
    return {"application": rows[0] if rows else None}


@router.get("/hr/applications/{app_id}/profile")
def hr_get_opted_in_candidate_profile(
    app_id: uuid.UUID,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    """View structured, job-relevant details for an opted-in applicant (never unshared traits)."""
    apps = rest_request(
        "GET",
        "applications",
        access_token=user.access_token,
        params={"id": f"eq.{app_id}", "select": "id,student_id,resume_id,status,match_score,cover_note,match_reasons_json"},
    ) or []
    if not apps:
        raise HTTPException(status_code=404, detail="Application not found.")
    app_row = apps[0]
    sid = app_row["student_id"]
    if app_row["status"] == "withdrawn":
        raise HTTPException(status_code=403, detail="Student withdrew this application.")

    sp = rest_request("GET", "student_profiles", access_token=user.access_token, params={"user_id": f"eq.{sid}", "select": "branch,degree,grad_year,cgpa,bio,location,linkedin_url,instagram_url,leetcode_username,leetcode_stats_json,contact_email,contact_phone"}) or []
    base_p = rest_request("GET", "profiles", access_token=user.access_token, params={"id": f"eq.{sid}", "select": "github_url,portfolio_url"}) or []
    skills = rest_request("GET", "student_skills", access_token=user.access_token, params={"user_id": f"eq.{sid}", "select": "skill_name,proficiency"}) or []
    projects = rest_request("GET", "student_projects", access_token=user.access_token, params={"user_id": f"eq.{sid}", "select": "title,description,tech_stack,repo_url,live_url"}) or []
    certs = rest_request("GET", "student_certificates", access_token=user.access_token, params={"user_id": f"eq.{sid}", "select": "title,issuer,issued_date,credential_url"}) or []

    resume_url: str | None = None
    resume_name: str | None = None
    if app_row.get("resume_id"):
        r_rows = rest_request("GET", "resumes", access_token=user.access_token, params={"id": f"eq.{app_row['resume_id']}", "select": "storage_path,file_name"}) or []
        if r_rows:
            try:
                resume_url = storage_signed_url("resumes", r_rows[0]["storage_path"], access_token=user.access_token, expires_in=60)
                resume_name = r_rows[0].get("file_name")
            except HTTPException:
                resume_url = None

    sp_row = sp[0] if sp else {}
    bp_row = base_p[0] if base_p else {}
    lc_user = str(sp_row.get("leetcode_username") or "")
    connected_accounts = {
        "contact_email": str(sp_row.get("contact_email") or ""),
        "contact_phone": str(sp_row.get("contact_phone") or ""),
        "linkedin_url": str(sp_row.get("linkedin_url") or ""),
        "instagram_url": str(sp_row.get("instagram_url") or ""),
        "leetcode_username": lc_user,
        "leetcode_url": f"https://leetcode.com/u/{lc_user}/" if lc_user else "",
        "leetcode_stats": sp_row.get("leetcode_stats_json"),
        "github_url": str(bp_row.get("github_url") or ""),
        "portfolio_url": str(bp_row.get("portfolio_url") or ""),
    }

    return {
        "application_id": app_row["id"],
        "student_id": str(sid),
        "candidate_ref": str(sid)[:8],
        "status": app_row["status"],
        "match_score": app_row["match_score"],
        "cover_note": app_row.get("cover_note") or "",
        "career_profile": {
            "branch": sp_row.get("branch"),
            "degree": sp_row.get("degree"),
            "grad_year": sp_row.get("grad_year"),
            "cgpa": sp_row.get("cgpa"),
            "bio": sp_row.get("bio"),
            "location": sp_row.get("location"),
        },
        "connected_accounts": connected_accounts,
        "skills": skills,
        "projects": projects,
        "certificates": certs,
        "resume_download_url": resume_url,
        "resume_file_name": resume_name,
        "decision_policy": DECISION_POLICY,
    }


@router.post("/hr/applications/{app_id}/scan")
def hr_live_scan_candidate(
    app_id: uuid.UUID,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    """Run a live, compliant multi-signal scan (Resume ATS vs JD, GitHub, Portfolio, LeetCode, LinkedIn URL check)."""
    enforce_rate_limit(f"user:{user.user_id}", "hr_candidate_scan", limit=15, window_seconds=3600)
    apps = rest_request(
        "GET",
        "applications",
        access_token=user.access_token,
        params={
            "id": f"eq.{app_id}",
            "select": "id,student_id,resume_id,status,job_postings(id,title,company_name,description,required_skills)",
        },
    ) or []
    if not apps:
        raise HTTPException(status_code=404, detail="Application not found.")
    app_row = apps[0]
    if app_row["status"] == "withdrawn":
        raise HTTPException(status_code=403, detail="Student withdrew this application.")
    sid = app_row["student_id"]
    job = app_row.get("job_postings") or {}

    sp = rest_request(
        "GET",
        "student_profiles",
        access_token=user.access_token,
        params={"user_id": f"eq.{sid}", "select": "linkedin_url,instagram_url,leetcode_username,contact_email,contact_phone"},
    ) or []
    base_p = rest_request(
        "GET",
        "profiles",
        access_token=user.access_token,
        params={"id": f"eq.{sid}", "select": "github_url,portfolio_url"},
    ) or []
    projects = rest_request(
        "GET",
        "student_projects",
        access_token=user.access_token,
        params={"user_id": f"eq.{sid}", "select": "title,repo_url,live_url"},
    ) or []

    resume_text = ""
    if app_row.get("resume_id"):
        r_rows = rest_request(
            "GET",
            "resumes",
            access_token=user.access_token,
            params={"id": f"eq.{app_row['resume_id']}", "select": "extracted_text_redacted"},
        ) or []
        if r_rows:
            resume_text = str(r_rows[0].get("extracted_text_redacted") or "")

    sp_row = sp[0] if sp else {}
    bp_row = base_p[0] if base_p else {}
    connected_accounts = {
        "contact_email": str(sp_row.get("contact_email") or ""),
        "contact_phone": str(sp_row.get("contact_phone") or ""),
        "linkedin_url": str(sp_row.get("linkedin_url") or ""),
        "instagram_url": str(sp_row.get("instagram_url") or ""),
        "leetcode_username": str(sp_row.get("leetcode_username") or ""),
        "github_url": str(bp_row.get("github_url") or ""),
        "portfolio_url": str(bp_row.get("portfolio_url") or ""),
    }
    return run_live_candidate_scan(
        job=job,
        connected_accounts=connected_accounts,
        resume_text=resume_text,
        projects=projects,
    )


class CallNotifyBody(BaseModel):
    mode: str = Field("webrtc", pattern="^(webrtc|jitsi)$")
    jitsi_url: str = Field("", max_length=250)


@router.post("/hr/applications/{app_id}/call-notify")
def hr_notify_candidate_call(
    app_id: uuid.UUID,
    payload: CallNotifyBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    """Notify an opted-in candidate that HR initiated a live video call (also drops Jitsi fallback in chat)."""
    enforce_rate_limit(f"user:{user.user_id}", "hr_call_notify", limit=30, window_seconds=3600)
    apps = rest_request(
        "GET",
        "applications",
        access_token=user.access_token,
        params={"id": f"eq.{app_id}", "select": "id,student_id,status,job_postings(title,company_name)"},
    ) or []
    if not apps:
        raise HTTPException(status_code=404, detail="Application not found.")
    if apps[0]["status"] == "withdrawn":
        raise HTTPException(status_code=403, detail="Student withdrew this application.")
    sid = str(apps[0]["student_id"])
    job_title = (apps[0].get("job_postings") or {}).get("title") or "your application"
    if payload.jitsi_url and not payload.jitsi_url.startswith("https://meet.jit.si/"):
        raise HTTPException(status_code=400, detail="Fallback video URL must use https://meet.jit.si/.")
    notified = create_notification(
        user_id=sid,
        kind="incoming_call",
        title=f"HR started a video call for {job_title}",
        body="Open Career Hub → HR Connect to join the live call or use the Jitsi link." if payload.mode == "webrtc" else payload.jitsi_url,
        link_page="career",
    )
    if payload.mode == "jitsi" and payload.jitsi_url:
        try:
            rest_request(
                "POST",
                "messages",
                access_token=user.access_token,
                json_body={"sender": user.user_id, "recipient": sid, "body": payload.jitsi_url},
            )
        except HTTPException:
            pass
    return {"notified": notified, "student_id": sid}


@router.get("/hr/jobs/{job_id}/applicants/csv")
def hr_export_applicants_csv(
    job_id: uuid.UUID,
    status: str = Query("", pattern="^(|applied|reviewing|shortlisted|interview|offer|rejected|withdrawn)$"),
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    """Export opt-in applicants for a job as formula-injection-protected CSV."""
    params: dict[str, str] = {
        "job_id": f"eq.{job_id}",
        "select": "id,student_id,status,match_score,match_reasons_json,opted_in_at",
        "order": "match_score.desc,opted_in_at.asc",
    }
    if status:
        params["status"] = f"eq.{status}"
    apps = rest_request("GET", "applications", access_token=user.access_token, params=params) or []

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Candidate Ref", "Status", "Fit Estimate (0-100)", "Reasons Summary", "Opted In At"])
    for a in apps:
        summary = " | ".join(
            f"{r.get('criterion')}: {r.get('points')}/{r.get('max_points')}"
            for r in (a.get("match_reasons_json") or [])
            if isinstance(r, dict)
        )
        writer.writerow([
            sanitize_csv_cell(str(a["student_id"])[:8]),
            sanitize_csv_cell(a.get("status")),
            a.get("match_score", 0),
            sanitize_csv_cell(summary),
            sanitize_csv_cell(a.get("opted_in_at")),
        ])
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="applicants-{str(job_id)[:8]}.csv"'},
    )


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
