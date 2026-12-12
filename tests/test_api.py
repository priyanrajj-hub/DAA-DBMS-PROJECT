"""End-to-end FastAPI TestClient verification across all endpoints."""
from fastapi.testclient import TestClient

from api.main import app


def test_api_end_to_end_flows():
    with TestClient(app) as client:
        # 1. Health & Dashboard
        assert client.get("/api/health").status_code == 200
        dash = client.get("/api/dashboard?kind=PLACEMENT&algorithm=MinCostMaxFlow")
        assert dash.status_code == 200
        d = dash.json()
        assert d["kpis"]["total_students"] == 150
        assert d["kpis"]["total_openings"] == 42
        assert d["kpis"]["placed_count"] > 0

        # 2. Matching Lab graph, run, step-through trace, and compare
        g = client.get("/api/matching/graph?kind=PLACEMENT&algorithm=Dinic").json()
        assert len(g["openings"]) == 20
        assert len(g["edges"]) > 100

        run_resp = client.post("/api/matching/run", json={"kind": "PLACEMENT", "algorithm": "FordFulkerson"})
        assert run_resp.status_code == 200
        assert run_resp.json()["run"]["algorithm"] == "FordFulkerson"

        trace = client.get("/api/matching/trace?kind=PLACEMENT").json()
        assert trace["max_flow"] == run_resp.json()["run"]["matched"]
        assert trace["total_steps"] == trace["max_flow"]
        assert trace["reroute_steps"] > 0

        cmp_resp = client.get("/api/matching/compare?kind=PLACEMENT").json()
        assert len(cmp_resp["algorithms"]) == 6
        assert "Greedy" in cmp_resp["insight"]

        # 3. Student & Opening views
        students = client.get("/api/students?search=CSE").json()["students"]
        assert len(students) > 0
        st_detail = client.get(f"/api/students/{students[0]['student_id']}").json()
        assert len(st_detail["openings_eligibility"]) == 42

        openings = client.get("/api/openings?kind=PLACEMENT").json()["openings"]
        assert len(openings) == 20
        op_detail = client.get(f"/api/openings/{openings[0]['opening_id']}").json()
        assert "applicants" in op_detail

        # 4. SQL Console read-only enforcement + presets
        presets = client.get("/api/sql/presets").json()["queries"]
        assert len(presets) == 10
        q8_res = client.post("/api/sql/execute", json={"sql": presets[7]["sql"]})
        assert q8_res.status_code == 200
        assert q8_res.json()["row_count"] > 0

        bad_sql = client.post("/api/sql/execute", json={"sql": "DELETE FROM student"})
        assert bad_sql.status_code == 400

        # 5. Manual override capacity trigger check (409 when targeting a full opening) AND valid move + revert
        ctx = client.get("/api/overrides/context?kind=PLACEMENT&algorithm=MinCostMaxFlow").json()
        full_opening = next((o for o in ctx["openings"] if o["filled"] >= o["capacity"]), None)
        open_slot = next((o for o in ctx["openings"] if o["filled"] < o["capacity"]), None)
        other_student = next(
            (s for s in ctx["students"] if s["current_opening_id"] != full_opening["opening_id"]),
            None,
        )
        if full_opening and other_student:
            blocked = client.post(
                "/api/overrides/move",
                json={
                    "run_id": ctx["run"]["run_id"],
                    "student_id": other_student["student_id"],
                    "target_opening_id": full_opening["opening_id"],
                },
            )
            assert blocked.status_code == 409
            assert "capacity exceeded" in blocked.json()["detail"].lower()

        unplaced_student = next((s for s in ctx["students"] if s["current_opening_id"] is None), None)
        if open_slot and unplaced_student:
            moved = client.post(
                "/api/overrides/move",
                json={
                    "run_id": ctx["run"]["run_id"],
                    "student_id": unplaced_student["student_id"],
                    "target_opening_id": open_slot["opening_id"],
                },
            )
            assert moved.status_code == 200
            reverted = client.post(
                "/api/overrides/move",
                json={
                    "run_id": ctx["run"]["run_id"],
                    "student_id": unplaced_student["student_id"],
                    "target_opening_id": None,
                },
            )
            assert reverted.status_code == 200

        # 6. Export CSV & Report Data
        csv_resp = client.get("/api/export/csv?kind=PLACEMENT&algorithm=MinCostMaxFlow")
        assert csv_resp.status_code == 200
        assert "Roll No,Student Name" in csv_resp.text

        rep_resp = client.get("/api/export/report-data?algorithm=MinCostMaxFlow")
        assert rep_resp.status_code == 200
        assert len(rep_resp.json()["allocations"]) > 0

        # 7. Data Studio overview & multipart preview
        ds = client.get("/api/data-studio/overview").json()
        assert ds["preview"]["stats"]["unique_students"] == 150

        sample_csv = (
            "Roll No,Student Name,Dept,CGPA/Percent,Backlogs,Resume,Pref_Placement,Pref_Internship,Pref_Project\n"
            "cse23999,Test Student,C.S.E,82.5%,none,Built apps with py and postgres,Googel > Zoho,,\n"
        )
        prev_resp = client.post(
            "/api/data-studio/preview",
            files={"students_file": ("students.csv", sample_csv.encode("utf-8"), "text/csv")},
        )
        assert prev_resp.status_code == 200
        assert prev_resp.json()["stats"]["unique_students"] == 1
