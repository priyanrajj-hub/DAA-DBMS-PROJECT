"""Problem 14.009: Adaptive AI Interview & Evaluation Platform routes (IRT, voice/text, integrity, reports, rankings, shortlist)."""
from __future__ import annotations

import csv
import io
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from core.auth import AuthUser, get_current_user, require_roles
from core.career.adaptive_interview import (
    DIFFICULTY_B,
    build_session_report,
    compute_cohort_rankings,
    compute_integrity_score,
    evaluate_answer_rubric,
    generate_next_question,
    irt_update_theta,
    select_next_difficulty,
)
from core.rate_limit import enforce_rate_limit
from core.security import sanitize_csv_cell
from core.supabase_client import rest_request

router = APIRouter(prefix="/api", tags=["adaptive-ai-interview"])
STAFF_ROLES = ("professor", "trainer", "coordinator", "placement_officer", "principal", "admin")


class CreateInterviewConfigBody(BaseModel):
    company_name: str = Field(..., min_length=1, max_length=120)
    role_title: str = Field(..., min_length=2, max_length=140)
    company_profile: str = Field("", max_length=3000)
    job_description: str = Field(..., min_length=10, max_length=8000)
    required_skills: list[str] = Field(default_factory=list, max_length=25)
    knowledge_areas: list[str] = Field(default_factory=list, max_length=20)
    target_department: str = Field("", max_length=60)
    duration_minutes: int = Field(30, ge=5, le=90)
    question_count: int = Field(8, ge=3, le=20)
    shortlist_cutoff: int = Field(70, ge=0, le=100)
    status: str = Field("active", pattern="^(draft|active|closed)$")


class UpdateInterviewConfigBody(BaseModel):
    status: str | None = Field(None, pattern="^(draft|active|closed)$")
    shortlist_cutoff: int | None = Field(None, ge=0, le=100)


class StartSessionBody(BaseModel):
    config_id: uuid.UUID
    department: str = Field("", max_length=60)
    mode: str = Field("mixed", pattern="^(text|voice|mixed)$")
    identity_verified: bool = False
    identity_hash: str = Field("", max_length=128)


class SubmitAnswerBody(BaseModel):
    turn_id: uuid.UUID
    answer_text: str = Field(..., min_length=1, max_length=6000)
    transcript_source: str = Field("text", pattern="^(text|voice)$")
    include_ai: bool = False


class LogIntegrityEventBody(BaseModel):
    event_type: str = Field(..., pattern="^(identity_check|tab_switch|window_blur|paste|fullscreen_exit|timeout_submit|manual_submit)$")
    detail: dict = Field(default_factory=dict)


@router.get("/ai-interview/configs")
def list_interview_configs(user: AuthUser = Depends(get_current_user)):
    params: dict[str, str] = {"select": "*", "order": "created_at.desc", "limit": "100"}
    if user.role not in STAFF_ROLES:
        params["status"] = "eq.active"
    rows = rest_request("GET", "ai_interview_configs", access_token=user.access_token, params=params) or []
    return {"configs": rows}


@router.post("/staff/ai-interview/configs")
def staff_create_config(
    payload: CreateInterviewConfigBody,
    user: AuthUser = Depends(require_roles(*STAFF_ROLES)),
):
    enforce_rate_limit(f"user:{user.user_id}", "ai_cfg_create", limit=25, window_seconds=3600)
    rows = rest_request(
        "POST",
        "ai_interview_configs",
        access_token=user.access_token,
        json_body={
            "created_by": user.user_id,
            "company_name": payload.company_name.strip(),
            "role_title": payload.role_title.strip(),
            "company_profile": payload.company_profile.strip(),
            "job_description": payload.job_description.strip(),
            "required_skills": [s.strip() for s in payload.required_skills if s.strip()],
            "knowledge_areas": [a.strip() for a in payload.knowledge_areas if a.strip()],
            "target_department": payload.target_department.strip(),
            "duration_minutes": payload.duration_minutes,
            "question_count": payload.question_count,
            "shortlist_cutoff": payload.shortlist_cutoff,
            "status": payload.status,
        },
        prefer="return=representation",
    )
    return {"config": rows[0] if isinstance(rows, list) and rows else rows}


@router.patch("/staff/ai-interview/configs/{cfg_id}")
def staff_update_config(
    cfg_id: uuid.UUID,
    payload: UpdateInterviewConfigBody,
    user: AuthUser = Depends(require_roles(*STAFF_ROLES)),
):
    patch: dict = {}
    if payload.status is not None:
        patch["status"] = payload.status
    if payload.shortlist_cutoff is not None:
        patch["shortlist_cutoff"] = payload.shortlist_cutoff
    if not patch:
        raise HTTPException(status_code=400, detail="No fields to update.")
    rows = rest_request(
        "PATCH",
        "ai_interview_configs",
        access_token=user.access_token,
        params={"id": f"eq.{cfg_id}"},
        json_body=patch,
        prefer="return=representation",
    ) or []
    if not rows:
        raise HTTPException(status_code=404, detail="Config not found.")
    return {"config": rows[0]}


@router.post("/ai-interview/sessions/start")
def start_interview_session(payload: StartSessionBody, user: AuthUser = Depends(get_current_user)):
    """Start a timed adaptive AI interview session beginning at easy difficulty (IRT theta=0.0, b=-1.0)."""
    enforce_rate_limit(f"user:{user.user_id}", "ai_session_start", limit=30, window_seconds=3600)
    cfgs = rest_request(
        "GET",
        "ai_interview_configs",
        access_token=user.access_token,
        params={"id": f"eq.{payload.config_id}", "select": "*"},
    ) or []
    if not cfgs or cfgs[0]["status"] != "active":
        raise HTTPException(status_code=404, detail="Active interview configuration not found.")
    cfg = cfgs[0]

    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=int(cfg.get("duration_minutes") or 30))
    sess_rows = rest_request(
        "POST",
        "ai_interview_sessions",
        access_token=user.access_token,
        json_body={
            "config_id": str(payload.config_id),
            "student_id": user.user_id,
            "department": payload.department.strip()[:60],
            "current_theta": 0.0,
            "current_difficulty": "easy",
            "status": "in_progress",
            "mode": payload.mode,
            "identity_verified": payload.identity_verified,
            "identity_hash": payload.identity_hash[:128],
            "integrity_score": 100,
            "started_at": now.isoformat(),
            "expires_at": expires.isoformat(),
        },
        prefer="return=representation",
    )
    sess = sess_rows[0] if isinstance(sess_rows, list) and sess_rows else sess_rows

    if payload.identity_verified:
        rest_request(
            "POST",
            "ai_interview_events",
            access_token=user.access_token,
            json_body={"session_id": sess["id"], "event_type": "identity_check", "detail": {"verified": True}},
        )

    first_q = generate_next_question(cfg, turn_no=1, difficulty="easy", asked_topics=[])
    turn_rows = rest_request(
        "POST",
        "ai_interview_turns",
        access_token=user.access_token,
        json_body={
            "session_id": sess["id"],
            "turn_no": 1,
            "is_followup": False,
            "difficulty": first_q["difficulty"],
            "difficulty_b": first_q["difficulty_b"],
            "topic": first_q["topic"],
            "question_text": first_q["question_text"],
            "model_answer": first_q["model_answer"],
        },
        prefer="return=representation",
    )
    first_turn = turn_rows[0] if isinstance(turn_rows, list) and turn_rows else turn_rows
    if isinstance(first_turn, dict):
        first_turn.pop("model_answer", None)  # Hide model answer until after answering!
    return {"session": sess, "config": cfg, "current_turn": first_turn}


@router.get("/ai-interview/sessions/mine")
def list_my_sessions(user: AuthUser = Depends(get_current_user)):
    rows = rest_request(
        "GET",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={
            "student_id": f"eq.{user.user_id}",
            "select": "id,config_id,department,current_theta,current_difficulty,status,overall_score,integrity_score,shortlisted,competency_scores_json,started_at,completed_at,ai_interview_configs(company_name,role_title,duration_minutes,shortlist_cutoff)",
            "order": "created_at.desc",
            "limit": "50",
        },
    ) or []
    return {"sessions": rows}


@router.get("/ai-interview/sessions/{session_id}")
def get_session_detail(session_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    sess_rows = rest_request(
        "GET",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"id": f"eq.{session_id}", "select": "*"},
    ) or []
    if not sess_rows:
        raise HTTPException(status_code=404, detail="Session not found.")
    sess = sess_rows[0]
    cfg_rows = rest_request(
        "GET",
        "ai_interview_configs",
        access_token=user.access_token,
        params={"id": f"eq.{sess['config_id']}", "select": "*"},
    ) or []
    turns = rest_request(
        "GET",
        "ai_interview_turns",
        access_token=user.access_token,
        params={"session_id": f"eq.{session_id}", "select": "*", "order": "turn_no.asc"},
    ) or []
    events = rest_request(
        "GET",
        "ai_interview_events",
        access_token=user.access_token,
        params={"session_id": f"eq.{session_id}", "select": "id,event_type,detail,created_at", "order": "created_at.asc"},
    ) or []
    for t in turns:
        if not (t.get("answer_text") or "").strip():
            t.pop("model_answer", None)
    return {"session": sess, "config": cfg_rows[0] if cfg_rows else {}, "turns": turns, "events": events}


@router.post("/ai-interview/sessions/{session_id}/answer")
def submit_session_answer(
    session_id: uuid.UUID,
    payload: SubmitAnswerBody,
    user: AuthUser = Depends(get_current_user),
):
    """Score answer across 5 competencies, update IRT theta, trigger follow-up probe or escalate difficulty."""
    enforce_rate_limit(f"user:{user.user_id}", "ai_answer", limit=180, window_seconds=3600)
    sess_rows = rest_request(
        "GET",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"id": f"eq.{session_id}", "select": "*"},
    ) or []
    if not sess_rows:
        raise HTTPException(status_code=404, detail="Session not found.")
    sess = sess_rows[0]
    if sess["status"] != "in_progress":
        raise HTTPException(status_code=400, detail="Session is already completed.")

    cfgs = rest_request(
        "GET",
        "ai_interview_configs",
        access_token=user.access_token,
        params={"id": f"eq.{sess['config_id']}", "select": "*"},
    ) or []
    cfg = cfgs[0] if cfgs else {}
    turns = rest_request(
        "GET",
        "ai_interview_turns",
        access_token=user.access_token,
        params={"session_id": f"eq.{session_id}", "select": "*", "order": "turn_no.asc"},
    ) or []
    target_turn = next((t for t in turns if str(t["id"]) == str(payload.turn_id)), None)
    if not target_turn:
        raise HTTPException(status_code=404, detail="Turn not found.")

    eval_res = evaluate_answer_rubric(
        payload.answer_text,
        topic=str(target_turn.get("topic") or ""),
        difficulty=str(target_turn.get("difficulty") or "easy"),
        config=cfg,
        question_text=str(target_turn.get("question_text") or ""),
        is_followup=bool(target_turn.get("is_followup")),
        ai_consent=bool(payload.include_ai and user.ai_consent),
    )

    b = float(target_turn.get("difficulty_b") if target_turn.get("difficulty_b") is not None else DIFFICULTY_B["easy"])
    new_theta = irt_update_theta(float(sess.get("current_theta") or 0.0), b, eval_res["score"] / 100.0)
    next_diff = select_next_difficulty(new_theta)
    now_iso = datetime.now(timezone.utc).isoformat()

    updated_turns = rest_request(
        "PATCH",
        "ai_interview_turns",
        access_token=user.access_token,
        params={"id": f"eq.{payload.turn_id}"},
        json_body={
            "answer_text": payload.answer_text.strip(),
            "transcript_source": payload.transcript_source,
            "theta_after": new_theta,
            "score": eval_res["score"],
            "competency_scores_json": eval_res["competencies"],
            "feedback_text": eval_res["feedback_text"],
            "strengths_json": eval_res["strengths"],
            "gaps_json": eval_res["gaps"],
            "answered_at": now_iso,
        },
        prefer="return=representation",
    ) or []
    answered_turn = updated_turns[0] if updated_turns else {**target_turn, "score": eval_res["score"], "theta_after": new_theta, "answer_text": payload.answer_text.strip()}

    all_turns = [answered_turn if str(t["id"]) == str(payload.turn_id) else t for t in turns]
    max_q = int(cfg.get("question_count") or 8)
    main_answered = sum(1 for t in all_turns if not t.get("is_followup") and (t.get("answer_text") or "").strip())
    next_turn_no = len(all_turns) + 1
    should_finish = (main_answered >= max_q and not eval_res["should_probe"]) or len(all_turns) >= max_q + 4

    if should_finish:
        sess["current_theta"] = new_theta
        sess["current_difficulty"] = next_diff
        report = build_session_report(session=sess, turns=all_turns, config=cfg)
        fin_rows = rest_request(
            "PATCH",
            "ai_interview_sessions",
            access_token=user.access_token,
            params={"id": f"eq.{session_id}"},
            json_body={
                "status": "completed",
                "current_theta": new_theta,
                "current_difficulty": next_diff,
                "overall_score": report["overall_score"],
                "competency_scores_json": report["competency_scores"],
                "report_json": report,
                "shortlisted": report["shortlisted"],
                "completed_at": now_iso,
            },
            prefer="return=representation",
        ) or []
        return {
            "completed": True,
            "evaluated_turn": answered_turn,
            "next_turn": None,
            "session": fin_rows[0] if fin_rows else sess,
            "report": report,
        }

    asked_topics = [str(t.get("topic") or "") for t in all_turns if t.get("topic")]
    is_probe = bool(eval_res["should_probe"])
    next_q = generate_next_question(
        cfg,
        turn_no=next_turn_no,
        difficulty=str(target_turn.get("difficulty") or "easy") if is_probe else next_diff,
        asked_topics=asked_topics,
        is_followup=is_probe,
        last_question=str(target_turn.get("question_text") or ""),
        last_answer=payload.answer_text.strip(),
        weak_gap=eval_res["probe_focus"],
        ai_consent=bool(payload.include_ai and user.ai_consent),
    )
    ins_turn = rest_request(
        "POST",
        "ai_interview_turns",
        access_token=user.access_token,
        json_body={
            "session_id": str(session_id),
            "turn_no": next_turn_no,
            "is_followup": next_q["is_followup"],
            "difficulty": next_q["difficulty"],
            "difficulty_b": next_q["difficulty_b"],
            "topic": next_q["topic"],
            "question_text": next_q["question_text"],
            "model_answer": next_q["model_answer"],
        },
        prefer="return=representation",
    )
    nt = ins_turn[0] if isinstance(ins_turn, list) and ins_turn else ins_turn
    if isinstance(nt, dict):
        nt.pop("model_answer", None)

    upd_sess = rest_request(
        "PATCH",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"id": f"eq.{session_id}"},
        json_body={"current_theta": new_theta, "current_difficulty": next_diff},
        prefer="return=representation",
    ) or []
    return {
        "completed": False,
        "evaluated_turn": {**answered_turn, "bars_evidence": eval_res.get("bars_evidence", {})},
        "next_turn": nt,
        "session": upd_sess[0] if upd_sess else sess,
        "report": None,
    }


@router.post("/ai-interview/sessions/{session_id}/event")
def log_integrity_event(
    session_id: uuid.UUID,
    payload: LogIntegrityEventBody,
    user: AuthUser = Depends(get_current_user),
):
    sess_rows = rest_request(
        "GET",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"id": f"eq.{session_id}", "select": "id,tab_switch_count,blur_count,paste_count,fullscreen_exit_count"},
    ) or []
    if not sess_rows:
        raise HTTPException(status_code=404, detail="Session not found.")
    s = sess_rows[0]
    tabs = int(s.get("tab_switch_count") or 0) + (1 if payload.event_type == "tab_switch" else 0)
    blurs = int(s.get("blur_count") or 0) + (1 if payload.event_type == "window_blur" else 0)
    pastes = int(s.get("paste_count") or 0) + (1 if payload.event_type == "paste" else 0)
    exits = int(s.get("fullscreen_exit_count") or 0) + (1 if payload.event_type == "fullscreen_exit" else 0)
    score = compute_integrity_score(
        tab_switch_count=tabs,
        blur_count=blurs,
        paste_count=pastes,
        fullscreen_exit_count=exits,
    )
    rest_request(
        "POST",
        "ai_interview_events",
        access_token=user.access_token,
        json_body={"session_id": str(session_id), "event_type": payload.event_type, "detail": payload.detail},
    )
    rest_request(
        "PATCH",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"id": f"eq.{session_id}"},
        json_body={
            "tab_switch_count": tabs,
            "blur_count": blurs,
            "paste_count": pastes,
            "fullscreen_exit_count": exits,
            "integrity_score": score,
        },
    )
    return {"integrity_score": score, "tab_switch_count": tabs, "blur_count": blurs, "paste_count": pastes, "fullscreen_exit_count": exits}


@router.post("/ai-interview/sessions/{session_id}/finish")
def finish_interview_session(session_id: uuid.UUID, user: AuthUser = Depends(get_current_user)):
    sess_rows = rest_request(
        "GET",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"id": f"eq.{session_id}", "select": "*"},
    ) or []
    if not sess_rows:
        raise HTTPException(status_code=404, detail="Session not found.")
    sess = sess_rows[0]
    cfgs = rest_request("GET", "ai_interview_configs", access_token=user.access_token, params={"id": f"eq.{sess['config_id']}", "select": "*"}) or []
    turns = rest_request("GET", "ai_interview_turns", access_token=user.access_token, params={"session_id": f"eq.{session_id}", "select": "*", "order": "turn_no.asc"}) or []
    report = build_session_report(session=sess, turns=turns, config=cfgs[0] if cfgs else {})
    now_iso = datetime.now(timezone.utc).isoformat()
    fin = rest_request(
        "PATCH",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"id": f"eq.{session_id}"},
        json_body={
            "status": "completed",
            "overall_score": report["overall_score"],
            "competency_scores_json": report["competency_scores"],
            "report_json": report,
            "shortlisted": report["shortlisted"],
            "completed_at": now_iso,
        },
        prefer="return=representation",
    ) or []
    return {"session": fin[0] if fin else sess, "report": report}


@router.get("/staff/ai-interview/configs/{cfg_id}/analytics")
def staff_cohort_analytics(
    cfg_id: uuid.UUID,
    cutoff: int | None = None,
    min_integrity: int = 60,
    user: AuthUser = Depends(require_roles(*STAFF_ROLES)),
):
    cfgs = rest_request("GET", "ai_interview_configs", access_token=user.access_token, params={"id": f"eq.{cfg_id}", "select": "*"}) or []
    if not cfgs:
        raise HTTPException(status_code=404, detail="Config not found.")
    sessions = rest_request(
        "GET",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"config_id": f"eq.{cfg_id}", "select": "*", "limit": "1000"},
    ) or []
    eff_cutoff = cutoff if cutoff is not None else int(cfgs[0].get("shortlist_cutoff") or 70)
    return {
        "config": cfgs[0],
        **compute_cohort_rankings(sessions, shortlist_cutoff=eff_cutoff, min_integrity=min_integrity),
    }


@router.get("/staff/ai-interview/configs/{cfg_id}/export.csv")
def staff_export_cohort_csv(
    cfg_id: uuid.UUID,
    cutoff: int | None = None,
    user: AuthUser = Depends(require_roles(*STAFF_ROLES)),
):
    cfgs = rest_request("GET", "ai_interview_configs", access_token=user.access_token, params={"id": f"eq.{cfg_id}", "select": "*"}) or []
    if not cfgs:
        raise HTTPException(status_code=404, detail="Config not found.")
    sessions = rest_request(
        "GET",
        "ai_interview_sessions",
        access_token=user.access_token,
        params={"config_id": f"eq.{cfg_id}", "select": "*", "limit": "1000"},
    ) or []
    eff_cutoff = cutoff if cutoff is not None else int(cfgs[0].get("shortlist_cutoff") or 70)
    data = compute_cohort_rankings(sessions, shortlist_cutoff=eff_cutoff)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["Rank", "Candidate Ref", "Department", "Overall Score", "Percentile", "IRT Theta", "Integrity", "Shortlisted", "Completed At"])
    for r in data["rankings"]:
        w.writerow([
            r["rank"],
            sanitize_csv_cell(r["candidate_ref"]),
            sanitize_csv_cell(r["department"]),
            r["overall_score"],
            r["percentile"],
            r["final_theta"],
            r["integrity_score"],
            "YES" if r["shortlisted"] else "NO",
            sanitize_csv_cell(r.get("completed_at") or ""),
        ])
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="ai-interview-rankings-{str(cfg_id)[:8]}.csv"'},
    )
