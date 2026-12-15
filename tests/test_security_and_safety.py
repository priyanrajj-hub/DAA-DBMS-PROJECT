"""Security, safety, SSRF, CSV injection, Officer PIN lock, waitlist backfill, and audit trail tests."""
import pytest
from fastapi.testclient import TestClient

from api.main import app
from core.security import sanitize_csv_cell, validate_safe_external_url


def test_ssrf_url_validation_and_csv_formula_escaping():
    # Blocked local, metadata, private IPs, and non-HTTPS schemes
    for bad in (
        "http://127.0.0.1:8000/api/health",
        "https://127.0.0.1/secret",
        "http://localhost/admin",
        "https://169.254.169.254/latest/meta-data/",
        "https://192.168.1.10/data.csv",
        "https://10.0.0.5/internal.json",
        "file:///etc/passwd",
        "https://user:pass@github.com/org/repo.csv",
    ):
        with pytest.raises(ValueError):
            validate_safe_external_url(bad, allow_http=False)

    # CSV formula injection neutralization
    assert sanitize_csv_cell("=CMD|'/C calc'!A0") == "'=CMD|'/C calc'!A0"
    assert sanitize_csv_cell("+1+1") == "'+1+1"
    assert sanitize_csv_cell("-2+3") == "'-2+3"
    assert sanitize_csv_cell("@SUM(1,2)") == "'@SUM(1,2)"
    assert sanitize_csv_cell("\t=1") == "'\t=1"
    assert sanitize_csv_cell("Normal Student") == "Normal Student"
    assert sanitize_csv_cell(8.92) == 8.92


def test_security_headers_upload_limit_and_secret_redaction():
    with TestClient(app) as client:
        r = client.get("/api/institution")
        assert r.status_code == 200
        assert r.headers.get("x-content-type-options") == "nosniff"
        assert r.headers.get("x-frame-options") == "DENY"
        inst = r.json()["institution"]
        assert "admin_pin_hash" not in inst
        assert "admin_hmac_secret" not in inst

        snap = client.get("/api/export/snapshot.json")
        assert snap.status_code == 200
        snap_data = snap.json()
        assert "admin_pin_hash" not in snap_data["institution"]
        assert "admin_hmac_secret" not in snap_data["institution"]
        assert len(snap_data["students"]) == 150

        # Oversized CSV upload (>5 MB) must be rejected cleanly with 413
        huge_csv = b"Roll No,Student Name\n" + (b"23CS001,Test User\n" * 350000)
        up = client.post(
            "/api/data-studio/preview",
            files={"students_file": ("huge.csv", huge_csv, "text/csv")},
        )
        assert up.status_code == 413


def test_officer_pin_lock_and_audit_trail_and_waitlist_backfill():
    with TestClient(app) as client:
        orig_inst = client.get("/api/institution").json()["institution"]

        try:
            # 1. Enable Officer PIN Lock
            en = client.post("/api/security/enable-lock", json={"pin": "4321"})
            assert en.status_code == 200
            token = en.json()["token"]
            assert en.json()["lock_enabled"] is True

            # Clear cookie on test client to simulate an unauthenticated student/public visitor
            client.cookies.clear()
            assert client.get("/api/security/status").json()["is_unlocked"] is False

            # Mutations must return 403 without valid Officer session
            blocked_put = client.put(
                "/api/institution",
                json={
                    "college_name": "Unauthorized Change",
                    "college_short": "BAD",
                    "coordinator_name": "Anon",
                    "coordinator_email": "anon@bad.edu",
                    "academic_cycle": "2027",
                    "gpa_scale": 10.0,
                    "one_offer_policy": "PER_CATEGORY",
                },
            )
            assert blocked_put.status_code == 403

            # Wrong PIN -> 401 & logged
            bad_unlock = client.post("/api/security/unlock", json={"pin": "0000"})
            assert bad_unlock.status_code == 401

            # Valid PIN -> 200 & works with X-Admin-Token
            ok_unlock = client.post("/api/security/unlock", json={"pin": "4321"})
            assert ok_unlock.status_code == 200
            good_tok = ok_unlock.json()["token"]
            assert good_tok

            # Verify readiness & audit log capture
            rd = client.get("/api/security/readiness")
            assert rd.status_code == 200
            assert rd.json()["lock_enabled"] is True
            assert len(rd.json()["triggers"]) >= 2

            # Audit log must be denied anonymously while Officer Lock is active
            client.cookies.clear()
            assert client.get("/api/security/audit-log").status_code == 403
            assert client.get("/api/security/audit-log/csv").status_code == 403

            # Calling /lock anonymously must NOT record actor="officer_verified"
            anon_lock = client.post("/api/security/lock")
            assert anon_lock.status_code == 200

            al = client.get("/api/security/audit-log", headers={"X-Admin-Token": good_tok}).json()
            assert any(item["action"] == "UNLOCK_FAILED" for item in al["logs"])
            assert any(item["action"] == "UNLOCK_SUCCESS" for item in al["logs"])
            lock_events = [item for item in al["logs"] if item["action"] == "SESSION_LOCKED"]
            assert lock_events and lock_events[0]["actor"] == "anonymous"

            # 2. Declined-seat Waitlist Backfill while unlocked
            ctx = client.get("/api/overrides/context?kind=PLACEMENT&algorithm=MinCostMaxFlow").json()
            run_id = ctx["run"]["run_id"]
            placed_st = next((s for s in ctx["students"] if s["current_opening_id"] is not None), None)
            if placed_st:
                st_set = client.post(
                    "/api/overrides/offer-status",
                    headers={"X-Admin-Token": token},
                    json={"run_id": run_id, "student_id": placed_st["student_id"], "offer_status": "DECLINED"},
                )
                assert st_set.status_code == 200

                bf = client.post(
                    "/api/overrides/promote-waitlist",
                    headers={"X-Admin-Token": token},
                    json={"kind": "PLACEMENT", "algorithm": "MinCostMaxFlow"},
                )
                assert bf.status_code == 200
                assert bf.json()["freed_declined"] >= 1

            # Disable lock cleanly using verified token
            dis = client.post("/api/security/disable-lock", headers={"X-Admin-Token": good_tok})
            assert dis.status_code == 200
            assert dis.json()["lock_enabled"] is False
        finally:
            client.cookies.clear()
            # Ensure lock disabled & seeded dataset restored cleanly
            st = client.get("/api/security/status").json()
            if st["lock_enabled"]:
                un = client.post("/api/security/unlock", json={"pin": "4321"})
                if un.status_code == 200:
                    client.post("/api/security/disable-lock", headers={"X-Admin-Token": un.json()["token"]})
            client.post("/api/data-studio/reset-synthetic")
            client.put(
                "/api/institution",
                json={
                    "college_name": orig_inst["college_name"],
                    "college_short": orig_inst["college_short"],
                    "coordinator_name": orig_inst["coordinator_name"],
                    "coordinator_email": orig_inst["coordinator_email"],
                    "academic_cycle": orig_inst["academic_cycle"],
                    "gpa_scale": orig_inst["gpa_scale"],
                    "one_offer_policy": orig_inst["one_offer_policy"],
                },
            )
