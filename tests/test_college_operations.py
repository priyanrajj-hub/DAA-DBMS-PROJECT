"""Tests for multi-college configuration, custom branch ETL, mid-drive opening CRUD, offer tracking, and templates."""
from fastapi.testclient import TestClient

from api.main import app


def test_institution_profile_and_templates_and_shortlist():
    with TestClient(app) as client:
        # 1. Institution GET & PUT (preserving initial config afterwards)
        orig_res = client.get("/api/institution")
        assert orig_res.status_code == 200
        orig = orig_res.json()["institution"]

        try:
            upd = client.put(
                "/api/institution",
                json={
                    "college_name": "PSG Institute of Technology · T&P Cell",
                    "college_short": "PSG Tech",
                    "coordinator_name": "Dr. K. Ramesh",
                    "coordinator_email": "tpo@psgtech.edu",
                    "academic_cycle": "2026–27 Placement Drive",
                    "gpa_scale": 10.0,
                    "one_offer_policy": "PER_CATEGORY",
                },
            )
            assert upd.status_code == 200
            assert upd.json()["institution"]["college_short"] == "PSG Tech"
        finally:
            client.put(
                "/api/institution",
                json={
                    "college_name": orig["college_name"],
                    "college_short": orig["college_short"],
                    "coordinator_name": orig["coordinator_name"],
                    "coordinator_email": orig["coordinator_email"],
                    "academic_cycle": orig["academic_cycle"],
                    "gpa_scale": orig["gpa_scale"],
                    "one_offer_policy": orig["one_offer_policy"],
                },
            )

        # 2. Downloadable CSV & JSON templates for other colleges
        t_csv = client.get("/api/data-studio/template/students.csv")
        assert t_csv.status_code == 200
        assert "Roll No,Student Name,Branch" in t_csv.text

        t_json = client.get("/api/data-studio/template/openings.json")
        assert t_json.status_code == 200
        assert isinstance(t_json.json(), list)

        # 3. Preview CSV from another college with extra branches (AIML, Civil, MCA)
        other_college_csv = (
            "USN,Full Name,Department,Aggregate,Active Arrears,Technical Skills,Preferred Companies,InternshipPrefs,ProjectPrefs\n"
            "24AIML001,Rohan Patel,AI & ML,86.2%,none,python, scikit-learn, sql,Google > Deloitte,,\n"
            "24MCA009,Sneha Verma,MCA,8.45,0,java, postgres, aws,TCS > Infosys,,\n"
            "24CIV012,Arjun Menon,Civil Engineering,7.80,1,python, data analysis,Deloitte,,\n"
        )
        prev = client.post(
            "/api/data-studio/preview",
            files={"students_file": ("other.csv", other_college_csv.encode("utf-8"), "text/csv")},
        )
        assert prev.status_code == 200
        p_data = prev.json()
        assert p_data["stats"]["unique_students"] == 3
        kept_branches = {row["cleaned"]["branch"] for row in p_data["students_preview"]}
        assert kept_branches == {"AIML", "MCA", "CIVIL"}

        # 4. HR Recruiter Shortlist CSV export
        openings = client.get("/api/openings?kind=PLACEMENT&algorithm=MinCostMaxFlow").json()["openings"]
        assert len(openings) > 0
        oid = openings[0]["opening_id"]
        shortlist = client.get(f"/api/export/shortlist/{oid}?algorithm=MinCostMaxFlow")
        assert shortlist.status_code == 200
        assert "Company Score,Pref Rank,Roll No" in shortlist.text

        # 5. Offer Acceptance lifecycle toggle & CSV export verification (revert afterwards)
        detail = client.get(f"/api/openings/{oid}?algorithm=MinCostMaxFlow").json()
        run_id = detail["opening"]["run_id"]
        seated_student = next((ap for ap in detail["applicants"] if ap["seated"]), None)
        if run_id and seated_student:
            orig_status = seated_student.get("offer_status") or "PENDING"
            try:
                upd_st = client.post(
                    "/api/overrides/offer-status",
                    json={
                        "run_id": run_id,
                        "student_id": seated_student["student_id"],
                        "offer_status": "ACCEPTED",
                    },
                )
                assert upd_st.status_code == 200
                rep = client.get("/api/export/report-data?algorithm=MinCostMaxFlow").json()
                assert rep["offer_summary"]["ACCEPTED"] >= 1
            finally:
                client.post(
                    "/api/overrides/offer-status",
                    json={
                        "run_id": run_id,
                        "student_id": seated_student["student_id"],
                        "offer_status": orig_status,
                    },
                )


def test_add_opening_and_adjust_capacity_mid_drive():
    with TestClient(app) as client:
        # Run on a clean synthetic state via temporary dataset? Reset restores 150 seeded cleanly.
        try:
            create_resp = client.post(
                "/api/openings",
                json={
                    "org_name": "Atlassian Demo",
                    "kind": "PLACEMENT",
                    "title": "Platform Engineer",
                    "capacity": 3,
                    "min_cgpa": 7.2,
                    "max_backlogs": 0,
                    "branches": ["CSE", "IT", "ECE"],
                    "skills": ["python", "sql"],
                    "package_display": "₹32 LPA",
                    "location": "Bengaluru",
                    "rerun_matching": False,
                },
            )
            assert create_resp.status_code == 200
            new_oid = create_resp.json()["opening_id"]

            cap_resp = client.patch(
                f"/api/openings/{new_oid}/capacity",
                json={"capacity": 5, "rerun_matching": False},
            )
            assert cap_resp.status_code == 200
            assert cap_resp.json()["capacity"] == 5

            dup_resp = client.post(
                "/api/openings",
                json={
                    "org_name": "Atlassian Demo",
                    "kind": "PLACEMENT",
                    "capacity": 2,
                    "rerun_matching": False,
                },
            )
            assert dup_resp.status_code == 409
        finally:
            client.post("/api/data-studio/reset-synthetic")
