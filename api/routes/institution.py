"""Institution profile, multi-college campus presets, and placement policy configuration routes."""
from typing import Any

from fastapi import APIRouter, Request

from api.schemas import CollegePresetRequest, InstitutionUpdateRequest
from core.auth import authorize_core_endpoint
from core.config import DB_PATH, RAW_DIR
from core.security import record_audit
from db.database import (
    ensure_operational_schema,
    get_connection,
    run_all_algorithms_and_persist,
)
from etl.generator import write_raw_dataset
from etl.pipeline import run_etl

router = APIRouter(prefix="/api/institution", tags=["institution"])

COLLEGE_PRESETS: list[dict[str, Any]] = [
    {
        "id": "engineering_campus",
        "college_name": "Campus Career & Placement Cell",
        "college_short": "AllocIQ Campus",
        "coordinator_name": "Training & Placement Officer",
        "coordinator_email": "placement@college.edu",
        "academic_cycle": "2026–27 Placement Cycle",
        "description": "Default 6-branch engineering cohort (150 students, 42 openings, 201 seats).",
        "seed": 42,
        "n_students": 150,
    },
    {
        "id": "autonomous_tech",
        "college_name": "Autonomous Institute of Technology · T&P Cell",
        "college_short": "AIT Career Cell",
        "coordinator_name": "Prof. Placement Coordinator",
        "coordinator_email": "tpo@aitcampus.edu",
        "academic_cycle": "2026–27 Autumn Drive",
        "description": "Large 180-student autonomous campus drive (higher recruiter demand across 42 roles).",
        "seed": 108,
        "n_students": 180,
    },
    {
        "id": "global_coop",
        "college_name": "University Co-Op & Research Allocation Office",
        "college_short": "Co-Op Office",
        "coordinator_name": "Dean of Industry & Projects",
        "coordinator_email": "coop@university.edu",
        "academic_cycle": "Spring 2027 Co-Op Cohort",
        "description": "120-student focused research capstone, R&D internship, and core placement cohort.",
        "seed": 77,
        "n_students": 120,
    },
]


def _get_institution_payload(conn) -> dict[str, Any]:
    ensure_operational_schema(conn)
    # Explicitly select non-secret columns so admin_pin_hash / admin_hmac_secret are never returned.
    row = dict(
        conn.execute(
            """
            SELECT institution_id, college_name, college_short, coordinator_name,
                   coordinator_email, academic_cycle, gpa_scale, one_offer_policy,
                   admin_lock_enabled, updated_at
            FROM institution_config WHERE institution_id = 1
            """
        ).fetchone()
    )
    students_cnt = conn.execute("SELECT COUNT(*) FROM student").fetchone()[0]
    openings_cnt = conn.execute("SELECT COUNT(*) FROM opening").fetchone()[0]
    seats_cnt = conn.execute("SELECT COALESCE(SUM(capacity), 0) FROM opening").fetchone()[0]
    branches = [
        r["branch"]
        for r in conn.execute("SELECT DISTINCT branch FROM student ORDER BY branch").fetchall()
    ]
    offer_rows = conn.execute(
        """
        SELECT COALESCE(offer_status, 'PENDING') AS status, COUNT(*) AS cnt
        FROM v_allocation_detail
        WHERE algorithm = 'MinCostMaxFlow'
        GROUP BY COALESCE(offer_status, 'PENDING')
        """
    ).fetchall()
    offer_counts = {r["status"]: r["cnt"] for r in offer_rows}

    return {
        "institution": row,
        "stats": {
            "students": students_cnt,
            "openings": openings_cnt,
            "seats": seats_cnt,
            "branches": branches,
            "offer_counts": offer_counts,
        },
        "presets": COLLEGE_PRESETS,
    }


@router.get("")
def get_institution():
    """Return active college configuration, branch telemetry, offer counts, and presets."""
    conn = get_connection()
    try:
        return _get_institution_payload(conn)
    finally:
        conn.close()


@router.put("")
def update_institution(payload: InstitutionUpdateRequest, request: Request):
    """Update college identity, coordinator ('Sir') name/email, cycle, and policy rules."""
    gpa_scale = payload.gpa_scale if payload.gpa_scale in (4.0, 10.0, 100.0) else 10.0
    conn = get_connection()
    try:
        ensure_operational_schema(conn)
        actor = authorize_core_endpoint(request, conn, allowed_roles=("admin",))
        conn.execute(
            """
            UPDATE institution_config
               SET college_name = ?,
                   college_short = ?,
                   coordinator_name = ?,
                   coordinator_email = ?,
                   academic_cycle = ?,
                   gpa_scale = ?,
                   one_offer_policy = ?,
                   updated_at = datetime('now')
             WHERE institution_id = 1
            """,
            (
                payload.college_name.strip(),
                payload.college_short.strip(),
                payload.coordinator_name.strip(),
                payload.coordinator_email.strip(),
                payload.academic_cycle.strip(),
                gpa_scale,
                payload.one_offer_policy,
            ),
        )
        record_audit(
            conn,
            "UPDATE_INSTITUTION",
            "institution_config",
            1,
            {"college_name": payload.college_name.strip(), "academic_cycle": payload.academic_cycle.strip()},
            actor=actor,
        )
        conn.commit()
        return _get_institution_payload(conn)
    finally:
        conn.close()


@router.post("/apply-preset")
def apply_college_preset(payload: CollegePresetRequest, request: Request):
    """Switch active college preset (regenerating cohort cleanly and preserving optional custom names)."""
    conn_check = get_connection()
    try:
        ensure_operational_schema(conn_check)
        actor = authorize_core_endpoint(request, conn_check, allowed_roles=("admin",))
    finally:
        conn_check.close()

    preset = next((p for p in COLLEGE_PRESETS if p["id"] == payload.preset_id), COLLEGE_PRESETS[0])
    write_raw_dataset(raw_dir=RAW_DIR, n_students=preset["n_students"], seed=preset["seed"])
    conn, _ = run_etl(db_path=DB_PATH, raw_dir=RAW_DIR)
    try:
        ensure_operational_schema(conn)
        college_name = (payload.college_name or "").strip() or preset["college_name"]
        coordinator_name = (payload.coordinator_name or "").strip() or preset["coordinator_name"]
        conn.execute(
            """
            UPDATE institution_config
               SET college_name = ?,
                   college_short = ?,
                   coordinator_name = ?,
                   coordinator_email = ?,
                   academic_cycle = ?,
                   updated_at = datetime('now')
             WHERE institution_id = 1
            """,
            (
                college_name,
                preset["college_short"],
                coordinator_name,
                preset["coordinator_email"],
                preset["academic_cycle"],
            ),
        )
        run_all_algorithms_and_persist(conn)
        record_audit(
            conn,
            "APPLY_COLLEGE_PRESET",
            "institution_config",
            preset["id"],
            {"college_name": college_name, "students": preset["n_students"]},
            actor=actor,
        )
        conn.commit()
        return _get_institution_payload(conn)
    finally:
        conn.close()
