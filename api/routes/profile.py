"""Phase 2: Student profile, portfolio entities, AI consent, private versioned resumes & Delete-My-Data."""
from __future__ import annotations

import uuid
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user
from core.career.candidate_scan import normalize_contact_phone
from core.career.leetcode import (
    normalize_contact_email,
    normalize_instagram_url,
    normalize_leetcode_username,
)
from core.career.resume_parser import MAX_RESUME_BYTES, parse_resume_bytes, redact_pii
from core.rate_limit import enforce_rate_limit
from core.supabase_client import (
    admin_delete_auth_user,
    rest_request,
    storage_delete,
    storage_list_prefix,
    storage_signed_url,
    storage_upload,
)

router = APIRouter(prefix="/api/career", tags=["student-profile"])


def _check_https_url(url: str, field_name: str, *, required_host: str | None = None) -> str:
    val = (url or "").strip()
    if not val:
        return ""
    parsed = urlparse(val)
    if parsed.scheme.lower() != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail=f"{field_name} must start with https://.")
    if required_host:
        host = parsed.hostname.lower()
        if not (host == required_host or host.endswith("." + required_host)):
            raise HTTPException(status_code=400, detail=f"{field_name} must be hosted on {required_host}.")
    return val


class ProfileUpdateBody(BaseModel):
    full_name: str = Field("", max_length=100)
    headline: str = Field("", max_length=160)
    portfolio_url: str = Field("", max_length=300)
    github_url: str = Field("", max_length=300)
    email_visible: bool = False
    ai_consent: bool = False
    branch: str = Field("", max_length=40)
    degree: str = Field("", max_length=80)
    grad_year: int | None = Field(None, ge=2000, le=2040)
    cgpa: float | None = Field(None, ge=0.0, le=10.0)
    bio: str = Field("", max_length=800)
    location: str = Field("", max_length=80)
    linkedin_url: str = Field("", max_length=300)
    instagram_url: str = Field("", max_length=300)
    leetcode_username: str = Field("", max_length=160)
    contact_email: str = Field("", max_length=160)
    contact_phone: str = Field("", max_length=30)
    open_to_hr_contact: bool = False


class EducationBody(BaseModel):
    institution: str = Field(..., min_length=1, max_length=140)
    degree: str = Field(..., min_length=1, max_length=100)
    field_of_study: str = Field("", max_length=100)
    start_year: int | None = Field(None, ge=1990, le=2040)
    end_year: int | None = Field(None, ge=1990, le=2045)
    grade: str = Field("", max_length=40)
    highlights: str = Field("", max_length=400)


class SkillBody(BaseModel):
    skill_name: str = Field(..., min_length=1, max_length=60)
    proficiency: str = Field("intermediate", pattern="^(beginner|intermediate|advanced)$")
    source: str = Field("manual", pattern="^(manual|resume)$")


class ProjectBody(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
    description: str = Field("", max_length=1000)
    tech_stack: list[str] = Field(default_factory=list, max_length=20)
    repo_url: str = Field("", max_length=300)
    live_url: str = Field("", max_length=300)


class CertificateBody(BaseModel):
    title: str = Field(..., min_length=1, max_length=140)
    issuer: str = Field(..., min_length=1, max_length=120)
    issued_date: str | None = Field(None, pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    credential_url: str = Field("", max_length=300)


class DeleteDataBody(BaseModel):
    confirm: str = Field(..., min_length=1, max_length=40)


@router.get("/profile")
def get_full_profile(user: AuthUser = Depends(get_current_user)):
    """Load complete student career profile, entities, and resume version history (RLS-enforced)."""
    tok = user.access_token
    uid = user.user_id

    sp_rows = rest_request("GET", "student_profiles", access_token=tok, params={"user_id": f"eq.{uid}", "select": "*"}) or []
    educations = rest_request("GET", "student_educations", access_token=tok, params={"user_id": f"eq.{uid}", "select": "*", "order": "end_year.desc.nullslast,created_at.desc"}) or []
    skills = rest_request("GET", "student_skills", access_token=tok, params={"user_id": f"eq.{uid}", "select": "*", "order": "skill_name.asc"}) or []
    projects = rest_request("GET", "student_projects", access_token=tok, params={"user_id": f"eq.{uid}", "select": "*", "order": "created_at.desc"}) or []
    certificates = rest_request("GET", "student_certificates", access_token=tok, params={"user_id": f"eq.{uid}", "select": "*", "order": "issued_date.desc.nullslast,created_at.desc"}) or []
    resumes = rest_request(
        "GET",
        "resumes",
        access_token=tok,
        params={
            "user_id": f"eq.{uid}",
            "select": "id,version,file_name,mime_type,size_bytes,sha256,is_active,created_at",
            "order": "version.desc",
        },
    ) or []

    return {
        "profile": user.to_public_dict(),
        "career_profile": sp_rows[0] if sp_rows else {
            "user_id": uid,
            "branch": "",
            "degree": "",
            "grad_year": None,
            "cgpa": None,
            "bio": "",
            "location": "",
            "linkedin_url": "",
            "instagram_url": "",
            "leetcode_username": "",
            "contact_email": "",
            "contact_phone": "",
            "leetcode_stats_json": None,
            "open_to_hr_contact": False,
        },
        "educations": educations,
        "skills": skills,
        "projects": projects,
        "certificates": certificates,
        "resumes": resumes,
    }


@router.put("/profile")
def update_full_profile(payload: ProfileUpdateBody, user: AuthUser = Depends(get_current_user)):
    """Update base profile (non-role fields only), AI consent, and extended student career fields."""
    enforce_rate_limit(f"user:{user.user_id}", "profile_write", limit=60, window_seconds=3600)
    portfolio_url = _check_https_url(payload.portfolio_url, "Portfolio URL")
    github_url = _check_https_url(payload.github_url, "GitHub URL", required_host="github.com")
    linkedin_url = _check_https_url(payload.linkedin_url, "LinkedIn URL", required_host="linkedin.com")
    try:
        instagram_url = normalize_instagram_url(payload.instagram_url)
        leetcode_username = normalize_leetcode_username(payload.leetcode_username)
        contact_email = normalize_contact_email(payload.contact_email)
        contact_phone = normalize_contact_phone(payload.contact_phone)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    rest_request(
        "PATCH",
        "profiles",
        access_token=user.access_token,
        params={"id": f"eq.{user.user_id}"},
        json_body={
            "full_name": payload.full_name.strip(),
            "headline": payload.headline.strip(),
            "portfolio_url": portfolio_url,
            "github_url": github_url,
            "email_visible": payload.email_visible,
            "ai_consent": payload.ai_consent,
        },
        prefer="return=representation",
    )

    sp_res = rest_request(
        "POST",
        "student_profiles",
        access_token=user.access_token,
        params={"on_conflict": "user_id"},
        json_body={
            "user_id": user.user_id,
            "branch": payload.branch.strip(),
            "degree": payload.degree.strip(),
            "grad_year": payload.grad_year,
            "cgpa": round(payload.cgpa, 2) if payload.cgpa is not None else None,
            "bio": payload.bio.strip(),
            "location": payload.location.strip(),
            "linkedin_url": linkedin_url,
            "instagram_url": instagram_url,
            "leetcode_username": leetcode_username,
            "contact_email": contact_email,
            "contact_phone": contact_phone,
            "open_to_hr_contact": payload.open_to_hr_contact,
        },
        prefer="resolution=merge-duplicates,return=representation",
    )
    return {"status": "ok", "career_profile": sp_res[0] if isinstance(sp_res, list) and sp_res else sp_res}


@router.post("/profile/educations")
def add_education(payload: EducationBody, user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "POST",
        "student_educations",
        access_token=user.access_token,
        json_body={
            "user_id": user.user_id,
            "institution": payload.institution.strip(),
            "degree": payload.degree.strip(),
            "field_of_study": payload.field_of_study.strip(),
            "start_year": payload.start_year,
            "end_year": payload.end_year,
            "grade": payload.grade.strip(),
            "highlights": payload.highlights.strip(),
        },
        prefer="return=representation",
    )
    return {"item": rows[0] if isinstance(rows, list) and rows else rows}


@router.delete("/profile/educations/{item_id}")
def delete_education(item_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request("DELETE", "student_educations", access_token=user.access_token, params={"id": f"eq.{item_id}", "user_id": f"eq.{user.user_id}"})
    return {"status": "deleted"}


@router.post("/profile/skills")
def add_skill(payload: SkillBody, user: AuthUser = Depends(get_current_user)):
    name = payload.skill_name.strip().lower()
    if not name:
        raise HTTPException(status_code=400, detail="Skill name cannot be blank.")
    rows = rest_request(
        "POST",
        "student_skills",
        access_token=user.access_token,
        params={"on_conflict": "user_id,skill_name"},
        json_body={
            "user_id": user.user_id,
            "skill_name": name,
            "proficiency": payload.proficiency,
            "source": payload.source,
        },
        prefer="resolution=merge-duplicates,return=representation",
    )
    return {"item": rows[0] if isinstance(rows, list) and rows else rows}


class BulkSkillsBody(BaseModel):
    skills: list[str] = Field(..., min_length=1, max_length=40)
    source: str = Field("resume", pattern="^(manual|resume)$")


@router.post("/profile/skills/bulk")
def add_skills_bulk(payload: BulkSkillsBody, user: AuthUser = Depends(get_current_user)):
    """Bulk-sync skills (e.g., detected from resume ATS) into student_skills idempotently."""
    cleaned = sorted({s.strip().lower()[:60] for s in payload.skills if s and s.strip()})
    if not cleaned:
        raise HTTPException(status_code=400, detail="No valid skills provided.")
    body = [
        {"user_id": user.user_id, "skill_name": s, "proficiency": "intermediate", "source": payload.source}
        for s in cleaned
    ]
    rows = rest_request(
        "POST",
        "student_skills",
        access_token=user.access_token,
        params={"on_conflict": "user_id,skill_name"},
        json_body=body,
        prefer="resolution=merge-duplicates,return=representation",
    ) or []
    return {"added": len(cleaned), "items": rows}


@router.delete("/profile/skills/{item_id}")
def delete_skill(item_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request("DELETE", "student_skills", access_token=user.access_token, params={"id": f"eq.{item_id}", "user_id": f"eq.{user.user_id}"})
    return {"status": "deleted"}


@router.post("/profile/projects")
def add_project(payload: ProjectBody, user: AuthUser = Depends(get_current_user)):
    repo_url = _check_https_url(payload.repo_url, "Repository URL")
    live_url = _check_https_url(payload.live_url, "Live URL")
    cleaned_stack = [t.strip()[:40] for t in payload.tech_stack if t and t.strip()][:20]
    rows = rest_request(
        "POST",
        "student_projects",
        access_token=user.access_token,
        json_body={
            "user_id": user.user_id,
            "title": payload.title.strip(),
            "description": payload.description.strip(),
            "tech_stack": cleaned_stack,
            "repo_url": repo_url,
            "live_url": live_url,
        },
        prefer="return=representation",
    )
    return {"item": rows[0] if isinstance(rows, list) and rows else rows}


@router.delete("/profile/projects/{item_id}")
def delete_project(item_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request("DELETE", "student_projects", access_token=user.access_token, params={"id": f"eq.{item_id}", "user_id": f"eq.{user.user_id}"})
    return {"status": "deleted"}


@router.post("/profile/certificates")
def add_certificate(payload: CertificateBody, user: AuthUser = Depends(get_current_user)):
    cred_url = _check_https_url(payload.credential_url, "Credential URL")
    rows = rest_request(
        "POST",
        "student_certificates",
        access_token=user.access_token,
        json_body={
            "user_id": user.user_id,
            "title": payload.title.strip(),
            "issuer": payload.issuer.strip(),
            "issued_date": payload.issued_date or None,
            "credential_url": cred_url,
        },
        prefer="return=representation",
    )
    return {"item": rows[0] if isinstance(rows, list) and rows else rows}


@router.delete("/profile/certificates/{item_id}")
def delete_certificate(item_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    rest_request("DELETE", "student_certificates", access_token=user.access_token, params={"id": f"eq.{item_id}", "user_id": f"eq.{user.user_id}"})
    return {"status": "deleted"}


@router.post("/resumes")
def upload_resume(resume: UploadFile = File(...), user: AuthUser = Depends(get_current_user)):
    """Upload a PDF/DOCX/TXT resume to private storage with version history (max 2 MB)."""
    enforce_rate_limit(f"user:{user.user_id}", "resume_upload", limit=10, window_seconds=3600)
    raw = resume.file.read(MAX_RESUME_BYTES + 1)
    try:
        parsed = parse_resume_bytes(raw, resume.filename)
    except ValueError as exc:
        status = 413 if "2 MB" in str(exc) else 400
        raise HTTPException(status_code=status, detail=str(exc)) from exc

    existing = rest_request(
        "GET",
        "resumes",
        access_token=user.access_token,
        params={"user_id": f"eq.{user.user_id}", "select": "version", "order": "version.desc", "limit": "1"},
    ) or []
    next_version = (int(existing[0]["version"]) + 1) if existing else 1
    object_path = f"{user.user_id}/{uuid.uuid4()}.{parsed.ext}"

    storage_upload("resumes", object_path, raw, parsed.mime_type, access_token=user.access_token)

    # Insert inactive first so a DB error never leaves the student with zero active resumes.
    inserted = rest_request(
        "POST",
        "resumes",
        access_token=user.access_token,
        json_body={
            "user_id": user.user_id,
            "version": next_version,
            "storage_path": object_path,
            "file_name": parsed.safe_filename,
            "mime_type": parsed.mime_type,
            "size_bytes": parsed.size_bytes,
            "sha256": parsed.sha256,
            "extracted_text_redacted": redact_pii(parsed.text)[:20000],
            "is_active": False,
        },
        prefer="return=representation",
    )
    row = inserted[0] if isinstance(inserted, list) and inserted else inserted
    if isinstance(row, dict) and row.get("id"):
        rest_request(
            "PATCH",
            "resumes",
            access_token=user.access_token,
            params={"user_id": f"eq.{user.user_id}", "is_active": "eq.true"},
            json_body={"is_active": False},
        )
        rest_request(
            "PATCH",
            "resumes",
            access_token=user.access_token,
            params={"id": f"eq.{row['id']}", "user_id": f"eq.{user.user_id}"},
            json_body={"is_active": True},
        )
        row["is_active"] = True
    if isinstance(row, dict):
        row = {k: v for k, v in row.items() if k != "extracted_text_redacted"}
    return {"status": "ok", "resume": row, "truncated": parsed.truncated}


@router.get("/resumes/{resume_id}/download")
def get_resume_download_url(resume_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    """Return a short-TTL (60s) signed download URL for an owned resume."""
    rows = rest_request(
        "GET",
        "resumes",
        access_token=user.access_token,
        params={"id": f"eq.{resume_id}", "user_id": f"eq.{user.user_id}", "select": "id,storage_path,file_name"},
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Resume not found.")
    signed = storage_signed_url("resumes", rows[0]["storage_path"], access_token=user.access_token, expires_in=60)
    return {"url": signed, "file_name": rows[0]["file_name"], "expires_in": 60}


@router.post("/resumes/{resume_id}/activate")
def activate_resume(resume_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    """Set a previously uploaded resume version as the active resume."""
    rows = rest_request(
        "GET",
        "resumes",
        access_token=user.access_token,
        params={"id": f"eq.{resume_id}", "user_id": f"eq.{user.user_id}", "select": "id"},
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Resume not found.")
    rest_request(
        "PATCH",
        "resumes",
        access_token=user.access_token,
        params={"user_id": f"eq.{user.user_id}", "is_active": "eq.true"},
        json_body={"is_active": False},
    )
    rest_request(
        "PATCH",
        "resumes",
        access_token=user.access_token,
        params={"id": f"eq.{resume_id}", "user_id": f"eq.{user.user_id}"},
        json_body={"is_active": True},
    )
    return {"status": "ok", "active_resume_id": str(resume_id)}


@router.delete("/resumes/{resume_id}")
def delete_resume(resume_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    """Delete a resume row and its private storage object."""
    rows = rest_request(
        "GET",
        "resumes",
        access_token=user.access_token,
        params={"id": f"eq.{resume_id}", "user_id": f"eq.{user.user_id}", "select": "id,storage_path"},
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Resume not found.")
    storage_delete("resumes", [rows[0]["storage_path"]], access_token=user.access_token)
    rest_request("DELETE", "resumes", access_token=user.access_token, params={"id": f"eq.{resume_id}", "user_id": f"eq.{user.user_id}"})
    return {"status": "deleted"}


@router.delete("/profile/me")
def delete_my_data(payload: DeleteDataBody, user: AuthUser = Depends(get_current_user)):
    """Permanently delete user's storage files, database rows, and auth account."""
    enforce_rate_limit(f"user:{user.user_id}", "delete_my_data", limit=3, window_seconds=3600)
    if payload.confirm.strip().upper() != "DELETE MY DATA":
        raise HTTPException(status_code=400, detail='Type "DELETE MY DATA" to confirm permanent deletion.')

    # Remove all user objects in private storage buckets first
    for bucket in ("resumes", "chat-attachments"):
        objs = storage_list_prefix(bucket, user.user_id, use_service_role=True)
        if objs:
            storage_delete(bucket, objs, use_service_role=True)

    # Record minimal non-PII deletion event, cascade delete profile, and remove auth user
    rest_request(
        "POST",
        "data_deletion_log",
        use_service_role=True,
        json_body={"deleted_role": user.role},
    )
    rest_request(
        "DELETE",
        "profiles",
        use_service_role=True,
        params={"id": f"eq.{user.user_id}"},
    )
    admin_delete_auth_user(user.user_id)
    return {"status": "deleted", "message": "All your career data, files, and account records have been removed."}
