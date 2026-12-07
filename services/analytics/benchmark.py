"""Performance & correctness benchmark for Assessment 05 & 06 Python utilities."""
from __future__ import annotations

import time
from app.analytics import compute_cohort_analytics
from app.grading import grade_mcq_deterministic
from app.schemas import CohortAnalyticsRequest, LearnerSnapshot, McqGradeRequest, QuestionDefinition


def run_benchmark() -> None:
    questions = [
        QuestionDefinition(
            id=f"q-{i}",
            type="single_choice",
            prompt=f"Sample question {i}",
            options=["A", "B", "C", "D"],
            correct_answers=["B"],
            points=2.0,
        )
        for i in range(50)
    ]
    answers = {f"q-{i}": "B" if i % 5 != 0 else "A" for i in range(50)}
    req = McqGradeRequest(questions=questions, answers=answers, passing_score_pct=70.0)

    t0 = time.perf_counter()
    for _ in range(500):
        res = grade_mcq_deterministic(req)
    t1 = time.perf_counter()

    assert res.score_pct == 80.0
    assert res.passed is True
    print(f"Graded 500 x 50-question exams in {(t1 - t0) * 1000:.2f} ms")

    snapshots = [
        LearnerSnapshot(
            user_id=f"u-{i}",
            full_name=f"Learner {i}",
            email=f"learner{i}@example.org",
            course_id=f"c-{i % 4}",
            course_title=f"Course {i % 4}",
            progress_pct=float((i * 17) % 100),
            avg_assessment_pct=float(50 + (i % 50)),
            failed_attempts=i % 4,
            overdue_assignments=1 if i % 7 == 0 else 0,
            days_since_last_activity=i % 21,
            enrollment_status="completed" if i % 6 == 0 else "active",
        )
        for i in range(1000)
    ]

    t2 = time.perf_counter()
    cohort = compute_cohort_analytics(CohortAnalyticsRequest(learners=snapshots))
    t3 = time.perf_counter()
    assert cohort.total_enrollments == 1000
    print(f"Computed cohort analytics for 1,000 enrollments in {(t3 - t2) * 1000:.2f} ms")


if __name__ == "__main__":
    run_benchmark()
