from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_and_readiness() -> None:
    assert client.get("/health").json()["status"] == "ok"
    assert client.get("/ready").json()["status"] == "ready"


def test_mcq_deterministic_grading_success_and_boundary() -> None:
    payload = {
        "passing_score_pct": 70,
        "questions": [
            {
                "id": "q1",
                "type": "single_choice",
                "prompt": "Which HTTP status code indicates Created?",
                "options": ["200", "201", "204", "400"],
                "correct_answers": ["201"],
                "points": 5,
            },
            {
                "id": "q2",
                "type": "multi_choice",
                "prompt": "Select ACID properties",
                "options": ["Atomicity", "Concurrency", "Isolation", "Latency"],
                "correct_answers": ["Atomicity", "Isolation"],
                "points": 5,
            },
        ],
        "answers": {
            "q1": "201",
            "q2": ["Atomicity"],  # partial subset -> 50% of 5 = 2.5
        },
    }
    resp = client.post("/api/v1/grade/mcq", json=payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["score_points"] == 7.5
    assert data["max_points"] == 10.0
    assert data["score_pct"] == 75.0
    assert data["passed"] is True

    # Selecting an incorrect option in multi_choice voids partial credit
    payload["answers"]["q2"] = ["Atomicity", "Latency"]
    resp2 = client.post("/api/v1/grade/mcq", json=payload)
    assert resp2.status_code == 200
    assert resp2.json()["score_points"] == 5.0
    assert resp2.json()["passed"] is False


def test_rubric_aggregation_and_invalid_bounds() -> None:
    valid_payload = {
        "criteria": [
            {"id": "arch", "title": "Architecture", "max_points": 50},
            {"id": "tests", "title": "Test Coverage", "max_points": 50},
        ],
        "scores": [
            {"criterion_id": "arch", "awarded_points": 45, "comment": "Strong boundaries"},
            {"criterion_id": "tests", "awarded_points": 40, "comment": "Good failure paths"},
        ],
        "passing_score_pct": 70,
        "is_late": True,
        "late_penalty_pct": 10,
    }
    resp = client.post("/api/v1/grade/rubric", json=valid_payload)
    assert resp.status_code == 200
    data = resp.json()
    assert data["raw_points"] == 85.0
    assert data["penalty_points"] == 8.5
    assert data["total_score"] == 76.5
    assert data["passed"] is True

    # Invalid score exceeding max_points
    invalid_payload = {
        **valid_payload,
        "scores": [
            {"criterion_id": "arch", "awarded_points": 60, "comment": ""},
            {"criterion_id": "tests", "awarded_points": 40, "comment": ""},
        ],
    }
    bad_resp = client.post("/api/v1/grade/rubric", json=invalid_payload)
    assert bad_resp.status_code == 400
    assert "exceed max" in bad_resp.json()["detail"]


def test_csv_import_handles_valid_and_invalid_rows() -> None:
    csv_text = (
        "id,type,prompt,options,correct_answers,points\n"
        "q1,single_choice,What is PostgreSQL?,RDBMS|NoSQL|Cache,RDBMS,10\n"
        "q2,single_choice,Bad row missing correct,A|B,Z,5\n"
    )
    resp = client.post("/api/v1/content/import-csv", json={"csv_content": csv_text})
    assert resp.status_code == 200
    data = resp.json()
    assert data["imported_count"] == 1
    assert data["error_count"] == 1
    assert data["questions"][0]["id"] == "q1"


def test_assignment_metadata_and_certificate_prep() -> None:
    meta_resp = client.post(
        "/api/v1/assignments/validate-metadata",
        json={
            "filename": "architecture-report.pdf",
            "size_bytes": 102400,
            "content_type": "application/pdf",
            "submitted_at_iso": "2026-12-07T10:30:00Z",
            "due_at_iso": "2026-12-07T10:00:00Z",
            "allow_late": True,
        },
    )
    assert meta_resp.status_code == 200
    assert meta_resp.json()["valid"] is True
    assert meta_resp.json()["is_late"] is True
    assert meta_resp.json()["minutes_late"] == 30

    bad_ext = client.post(
        "/api/v1/assignments/validate-metadata",
        json={
            "filename": "script.exe",
            "size_bytes": 500,
            "content_type": "application/octet-stream",
            "submitted_at_iso": "2026-12-07T09:00:00Z",
        },
    )
    assert bad_ext.status_code == 200
    assert bad_ext.json()["valid"] is False

    cert_resp = client.post(
        "/api/v1/certificates/prepare",
        json={
            "certificate_code": "EDU-2026-ARCH01",
            "recipient_name": "Aarav Mehta",
            "recipient_email": "aarav@orionlms.edu",
            "course_title": "Distributed Systems Architecture",
            "final_score_pct": 92.5,
            "issued_at_iso": "2026-12-07T10:00:00Z",
        },
    )
    assert cert_resp.status_code == 200
    assert cert_resp.json()["grade_band"] == "Distinction"
    assert len(cert_resp.json()["verification_digest"]) == 24


def test_cohort_analytics_at_risk_and_empty_cohort() -> None:
    empty_resp = client.post("/api/v1/analytics/cohort", json={"learners": []})
    assert empty_resp.status_code == 200
    assert empty_resp.json()["total_enrollments"] == 0

    cohort_resp = client.post(
        "/api/v1/analytics/cohort",
        json={
            "learners": [
                {
                    "user_id": "u1",
                    "full_name": "Nadia Patel",
                    "email": "nadia@orionlms.edu",
                    "course_id": "c1",
                    "course_title": "Backend Engineering",
                    "progress_pct": 22.0,
                    "avg_assessment_pct": 52.0,
                    "failed_attempts": 2,
                    "overdue_assignments": 1,
                    "days_since_last_activity": 16,
                    "enrollment_status": "active",
                },
                {
                    "user_id": "u2",
                    "full_name": "Rohan Iyer",
                    "email": "rohan@orionlms.edu",
                    "course_id": "c1",
                    "course_title": "Backend Engineering",
                    "progress_pct": 100.0,
                    "avg_assessment_pct": 91.0,
                    "failed_attempts": 0,
                    "overdue_assignments": 0,
                    "days_since_last_activity": 1,
                    "enrollment_status": "completed",
                },
            ]
        },
    )
    assert cohort_resp.status_code == 200
    body = cohort_resp.json()
    assert body["total_enrollments"] == 2
    assert body["overall_completion_rate_pct"] == 50.0
    assert body["high_risk_count"] == 1
    assert body["at_risk_learners"][0]["user_id"] == "u1"
    assert body["at_risk_learners"][0]["risk_level"] == "high"


def test_service_key_auth_failure_path(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ANALYTICS_API_KEY", "secret-key-123")
    denied = client.post("/api/v1/analytics/cohort", json={"learners": []})
    assert denied.status_code == 401
    allowed = client.post(
        "/api/v1/analytics/cohort",
        json={"learners": []},
        headers={"x-service-key": "secret-key-123"},
    )
    assert allowed.status_code == 200
