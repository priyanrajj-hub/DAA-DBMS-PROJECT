"""Phase 10: Connected accounts verification (LeetCode live stats, candidate email) & HR technical assessments."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from urllib.parse import quote, urlparse

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user, require_roles
from core.career.leetcode import fetch_leetcode_stats, normalize_leetcode_username
from core.career.notifications import create_notification, send_optional_email
from core.rate_limit import enforce_rate_limit
from core.supabase_client import rest_request

router = APIRouter(prefix="/api", tags=["socials-and-assessments"])


class QuestionInput(BaseModel):
    kind: str = Field(..., pattern="^(mcq|coding|short_answer)$")
    prompt: str = Field(..., min_length=5, max_length=4000)
    options: list[str] = Field(default_factory=list, max_length=10)
    correct_option_index: int | None = Field(None, ge=0, le=9)
    starter_code: str = Field("", max_length=4000)
    language: str = Field("python", pattern="^(python|javascript|cpp|java|sql|text)$")
    external_url: str = Field("", max_length=300)
    rubric: str = Field("", max_length=2000)
    points: int = Field(10, ge=1, le=100)


class CreateAssessmentBody(BaseModel):
    title: str = Field(..., min_length=2, max_length=140)
    description: str = Field("", max_length=2000)
    job_id: uuid.UUID | None = None
    duration_minutes: int = Field(30, ge=5, le=180)
    pass_score: int = Field(60, ge=0, le=100)
    status: str = Field("open", pattern="^(draft|open|closed)$")
    questions: list[QuestionInput] = Field(..., min_length=1, max_length=30)


class UpdateAssessmentStatusBody(BaseModel):
    status: str = Field(..., pattern="^(draft|open|closed)$")


class AssignAssessmentBody(BaseModel):
    student_id: uuid.UUID
    application_id: uuid.UUID | None = None
    due_at: str | None = None


class SubmitAssessmentBody(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)


class GradeSubmissionBody(BaseModel):
    manual_score: int = Field(..., ge=0, le=100)
    hr_feedback: str = Field("", max_length=2000)


class EmailCandidateBody(BaseModel):
    subject: str = Field(..., min_length=3, max_length=140)
    body: str = Field(..., min_length=5, max_length=4000)


def _safe_https_or_empty(url: str) -> str:
    val = (url or "").strip()
    if not val:
        return ""
    p = urlparse(val)
    if p.scheme.lower() != "https" or not p.hostname:
        raise HTTPException(status_code=400, detail="Problem link must start with https://.")
    return val


# --- LeetCode live public profile stats ---
@router.get("/career/leetcode/{username}")
def verify_leetcode_profile(username: str, user: AuthUser = Depends(get_current_user)):
    enforce_rate_limit(f"user:{user.user_id}", "leetcode_lookup", limit=20, window_seconds=3600)
    try:
        stats = fetch_leetcode_stats(username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return stats


@router.post("/career/profile/leetcode/refresh")
def refresh_own_leetcode(user: AuthUser = Depends(get_current_user)):
    enforce_rate_limit(f"user:{user.user_id}", "leetcode_refresh", limit=10, window_seconds=3600)
    sp = rest_request(
        "GET",
        "student_profiles",
        access_token=user.access_token,
        params={"user_id": f"eq.{user.user_id}", "select": "leetcode_username"},
    ) or []
    raw_user = str(sp[0].get("leetcode_username") or "") if sp else ""
    if not raw_user:
        raise HTTPException(status_code=400, detail="Save your LeetCode username in your profile first.")
    try:
        clean = normalize_leetcode_username(raw_user)
        stats = fetch_leetcode_stats(clean, force_refresh=True)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    rest_request(
        "PATCH",
        "student_profiles",
        access_token=user.access_token,
        params={"user_id": f"eq.{user.user_id}"},
        json_body={"leetcode_stats_json": stats},
    )
    return {"stats": stats}


@router.get("/hr/applications/{app_id}/leetcode")
def hr_fetch_candidate_leetcode(
    app_id: uuid.UUID,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    enforce_rate_limit(f"user:{user.user_id}", "hr_leetcode", limit=30, window_seconds=3600)
    apps = rest_request(
        "GET",
        "applications",
        access_token=user.access_token,
        params={"id": f"eq.{app_id}", "select": "id,student_id,status"},
    ) or []
    if not apps:
        raise HTTPException(status_code=404, detail="Application not found.")
    if apps[0]["status"] == "withdrawn":
        raise HTTPException(status_code=403, detail="Student withdrew this application.")
    sid = apps[0]["student_id"]
    sp = rest_request(
        "GET",
        "student_profiles",
        access_token=user.access_token,
        params={"user_id": f"eq.{sid}", "select": "leetcode_username"},
    ) or []
    lc_user = str(sp[0].get("leetcode_username") or "") if sp else ""
    if not lc_user:
        raise HTTPException(status_code=404, detail="Candidate has not linked a LeetCode username.")
    try:
        stats = fetch_leetcode_stats(lc_user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {"stats": stats}


@router.post("/hr/applications/{app_id}/email")
def hr_email_candidate(
    app_id: uuid.UUID,
    payload: EmailCandidateBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    enforce_rate_limit(f"user:{user.user_id}", "hr_email", limit=20, window_seconds=3600)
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
    sp = rest_request(
        "GET",
        "student_profiles",
        access_token=user.access_token,
        params={"user_id": f"eq.{sid}", "select": "contact_email"},
    ) or []
    to_email = str(sp[0].get("contact_email") or "").strip() if sp else ""

    sent, detail = send_optional_email(
        to_email=to_email or None,
        subject=payload.subject.strip(),
        text_body=payload.body.strip(),
    )
    notified = create_notification(
        user_id=sid,
        kind="hr_email",
        title=payload.subject.strip()[:140],
        body=payload.body.strip()[:300],
        link_page="career",
    )
    mailto_url = (
        f"mailto:{quote(to_email)}?subject={quote(payload.subject.strip())}&body={quote(payload.body.strip())}"
        if to_email
        else None
    )
    return {
        "email_sent": sent,
        "provider_status": detail,
        "in_app_notified": notified,
        "to_email": to_email or None,
        "mailto_url": mailto_url,
    }


# --- Verified HR Assessment Builder, Assignment & Grading ---
@router.post("/hr/assessments")
def hr_create_assessment(
    payload: CreateAssessmentBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    enforce_rate_limit(f"user:{user.user_id}", "hr_assessment_create", limit=20, window_seconds=3600)
    for idx, q in enumerate(payload.questions, start=1):
        if q.kind == "mcq":
            if len(q.options) < 2:
                raise HTTPException(status_code=400, detail=f"Question {idx}: MCQ needs at least 2 options.")
            if q.correct_option_index is None or q.correct_option_index >= len(q.options):
                raise HTTPException(status_code=400, detail=f"Question {idx}: select a valid correct option index.")
        _safe_https_or_empty(q.external_url)

    created = rest_request(
        "POST",
        "assessments",
        access_token=user.access_token,
        json_body={
            "hr_user_id": user.user_id,
            "job_id": str(payload.job_id) if payload.job_id else None,
            "title": payload.title.strip(),
            "description": payload.description.strip(),
            "duration_minutes": payload.duration_minutes,
            "pass_score": payload.pass_score,
            "status": payload.status,
        },
        prefer="return=representation",
    )
    asm = created[0] if isinstance(created, list) and created else created
    asm_id = asm["id"]

    for order_no, q in enumerate(payload.questions, start=1):
        q_rows = rest_request(
            "POST",
            "assessment_questions",
            access_token=user.access_token,
            json_body={
                "assessment_id": asm_id,
                "order_no": order_no,
                "kind": q.kind,
                "prompt": q.prompt.strip(),
                "options_json": [o.strip() for o in q.options if o.strip()] if q.kind == "mcq" else [],
                "starter_code": q.starter_code if q.kind == "coding" else "",
                "language": q.language,
                "external_url": _safe_https_or_empty(q.external_url),
                "points": q.points,
            },
            prefer="return=representation",
        )
        q_row = q_rows[0] if isinstance(q_rows, list) and q_rows else q_rows
        rest_request(
            "POST",
            "assessment_answer_keys",
            access_token=user.access_token,
            json_body={
                "question_id": q_row["id"],
                "assessment_id": asm_id,
                "correct_option_index": q.correct_option_index if q.kind == "mcq" else None,
                "rubric": q.rubric.strip(),
            },
        )
    return {"assessment": asm, "question_count": len(payload.questions)}


@router.get("/hr/assessments")
def hr_list_assessments(user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True))):
    params = {"select": "*", "order": "created_at.desc"}
    if user.role != "admin":
        params["hr_user_id"] = f"eq.{user.user_id}"
    rows = rest_request("GET", "assessments", access_token=user.access_token, params=params) or []
    return {"assessments": rows}


@router.patch("/hr/assessments/{assessment_id}")
def hr_update_assessment_status(
    assessment_id: uuid.UUID,
    payload: UpdateAssessmentStatusBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    params = {"id": f"eq.{assessment_id}"}
    if user.role != "admin":
        params["hr_user_id"] = f"eq.{user.user_id}"
    rows = rest_request(
        "PATCH",
        "assessments",
        access_token=user.access_token,
        params=params,
        json_body={"status": payload.status},
        prefer="return=representation",
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    return {"assessment": rows[0]}


@router.post("/hr/assessments/{assessment_id}/assign")
def hr_assign_assessment(
    assessment_id: uuid.UUID,
    payload: AssignAssessmentBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    asm_rows = rest_request(
        "GET",
        "assessments",
        access_token=user.access_token,
        params={"id": f"eq.{assessment_id}", "select": "id,title,status"},
    ) or []
    if not asm_rows:
        raise HTTPException(status_code=404, detail="Assessment not found.")
    rows = rest_request(
        "POST",
        "assessment_assignments",
        access_token=user.access_token,
        params={"on_conflict": "assessment_id,student_id"},
        json_body={
            "assessment_id": str(assessment_id),
            "student_id": str(payload.student_id),
            "application_id": str(payload.application_id) if payload.application_id else None,
            "assigned_by": user.user_id,
            "due_at": payload.due_at,
            "status": "assigned",
        },
        prefer="resolution=merge-duplicates,return=representation",
    )
    create_notification(
        user_id=str(payload.student_id),
        kind="assessment",
        title=f"Assessment assigned: {asm_rows[0]['title']}",
        body="Open Career Hub → Assessments to complete your test.",
        link_page="career",
    )
    return {"assignment": rows[0] if isinstance(rows, list) and rows else rows}


@router.get("/hr/assessments/{assessment_id}/submissions")
def hr_list_submissions(
    assessment_id: uuid.UUID,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    qs = rest_request(
        "GET",
        "assessment_questions",
        access_token=user.access_token,
        params={"assessment_id": f"eq.{assessment_id}", "select": "*", "order": "order_no.asc"},
    ) or []
    keys = rest_request(
        "GET",
        "assessment_answer_keys",
        access_token=user.access_token,
        params={"assessment_id": f"eq.{assessment_id}", "select": "*"},
    ) or []
    key_map = {k["question_id"]: k for k in keys}
    for q in qs:
        k = key_map.get(q["id"]) or {}
        q["correct_option_index"] = k.get("correct_option_index")
        q["rubric"] = k.get("rubric") or ""

    subs = rest_request(
        "GET",
        "assessment_submissions",
        access_token=user.access_token,
        params={"assessment_id": f"eq.{assessment_id}", "select": "*", "order": "submitted_at.desc"},
    ) or []
    assigns = rest_request(
        "GET",
        "assessment_assignments",
        access_token=user.access_token,
        params={"assessment_id": f"eq.{assessment_id}", "select": "*"},
    ) or []
    return {"questions": qs, "submissions": subs, "assignments": assigns}


@router.patch("/hr/submissions/{submission_id}/grade")
def hr_grade_submission(
    submission_id: uuid.UUID,
    payload: GradeSubmissionBody,
    user: AuthUser = Depends(require_roles("hr", "admin", require_verified_hr=True)),
):
    existing = rest_request(
        "GET",
        "assessment_submissions",
        access_token=user.access_token,
        params={"id": f"eq.{submission_id}", "select": "id,assessment_id,student_id,auto_score"},
    ) or []
    if not existing:
        raise HTTPException(status_code=404, detail="Submission not found.")
    auto_score = int(existing[0].get("auto_score") or 0)
    total = min(100, max(0, auto_score + payload.manual_score))
    now_iso = datetime.now(timezone.utc).isoformat()
    rows = rest_request(
        "PATCH",
        "assessment_submissions",
        access_token=user.access_token,
        params={"id": f"eq.{submission_id}"},
        json_body={
            "manual_score": payload.manual_score,
            "total_score": total,
            "hr_feedback": payload.hr_feedback.strip(),
            "status": "graded",
            "graded_at": now_iso,
        },
        prefer="return=representation",
    ) or []
    rest_request(
        "PATCH",
        "assessment_assignments",
        access_token=user.access_token,
        params={"assessment_id": f"eq.{existing[0]['assessment_id']}", "student_id": f"eq.{existing[0]['student_id']}"},
        json_body={"status": "graded"},
    )
    create_notification(
        user_id=str(existing[0]["student_id"]),
        kind="assessment_graded",
        title=f"Assessment graded: {total}/100",
        body=payload.hr_feedback.strip()[:200] or "View your score & feedback in Assessments.",
        link_page="career",
    )
    return {"submission": rows[0] if rows else None}


# --- Student Assessment Taking (zero answer-key exposure!) ---
@router.get("/career/assessments")
def student_list_assessments(user: AuthUser = Depends(get_current_user)):
    assigns = rest_request(
        "GET",
        "assessment_assignments",
        access_token=user.access_token,
        params={
            "student_id": f"eq.{user.user_id}",
            "select": "id,assessment_id,status,due_at,created_at,assessments(id,title,description,duration_minutes,pass_score,status)",
            "order": "created_at.desc",
        },
    ) or []
    subs = rest_request(
        "GET",
        "assessment_submissions",
        access_token=user.access_token,
        params={
            "student_id": f"eq.{user.user_id}",
            "select": "id,assessment_id,auto_score,manual_score,total_score,hr_feedback,status,submitted_at,graded_at",
        },
    ) or []
    sub_by_asm = {s["assessment_id"]: s for s in subs}
    for a in assigns:
        a["submission"] = sub_by_asm.get(a["assessment_id"])
    return {"assignments": assigns}


@router.get("/career/assessments/{assessment_id}/take")
def student_take_assessment(assessment_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    asm = rest_request(
        "GET",
        "assessments",
        access_token=user.access_token,
        params={"id": f"eq.{assessment_id}", "select": "id,title,description,duration_minutes,pass_score,status"},
    ) or []
    if not asm:
        raise HTTPException(status_code=404, detail="Assigned assessment not found.")
    # Strictly excludes assessment_answer_keys!
    qs = rest_request(
        "GET",
        "assessment_questions",
        access_token=user.access_token,
        params={
            "assessment_id": f"eq.{assessment_id}",
            "select": "id,order_no,kind,prompt,options_json,starter_code,language,external_url,points",
            "order": "order_no.asc",
        },
    ) or []
    return {"assessment": asm[0], "questions": qs}


@router.post("/career/assessments/{assessment_id}/submit")
def student_submit_assessment(
    assessment_id: uuid.UUID,
    payload: SubmitAssessmentBody,
    user: AuthUser = Depends(get_current_user),
):
    enforce_rate_limit(f"user:{user.user_id}", "assessment_submit", limit=15, window_seconds=3600)
    res = rest_request(
        "POST",
        "rpc/submit_assessment",
        access_token=user.access_token,
        json_body={
            "p_assessment_id": str(assessment_id),
            "p_answers": payload.answers,
        },
    )
    return {"submission": res}
