from __future__ import annotations

from collections import defaultdict

from .schemas import (
    AtRiskLearner,
    CohortAnalyticsRequest,
    CohortAnalyticsResponse,
    CourseCompletionSummary,
    LearnerSnapshot,
    ScoreDistributionBucket,
)

AT_RISK_RULES = {
    "description": "Deterministic transparent rule-based learner risk scoring (0-100).",
    "factors": [
        {"condition": "overdue_assignments >= 1", "points": 35, "reason": "Has overdue assignment(s)"},
        {"condition": "failed_attempts >= 2", "points": 30, "reason": "Multiple failed assessment attempts"},
        {"condition": "days_since_last_activity >= 14 and status == active", "points": 25, "reason": "Inactive for 14+ days"},
        {"condition": "progress_pct < 35 and avg_assessment_pct < 65", "points": 25, "reason": "Low progress combined with below-passing scores"},
        {"condition": "avg_assessment_pct < 60", "points": 20, "reason": "Average assessment score below 60%"},
    ],
    "thresholds": {"low": "0-29", "medium": "30-54", "high": "55+"},
}


def evaluate_learner_risk(learner: LearnerSnapshot) -> AtRiskLearner:
    """Compute transparent at-risk indicators for an enrolled learner."""
    if learner.enrollment_status in {"completed", "cancelled"}:
        return AtRiskLearner(
            user_id=learner.user_id,
            full_name=learner.full_name,
            email=learner.email,
            course_id=learner.course_id,
            course_title=learner.course_title,
            risk_level="low",
            risk_score=0,
            risk_reasons=[],
            progress_pct=learner.progress_pct,
            avg_assessment_pct=learner.avg_assessment_pct,
        )

    risk_score = 0
    reasons: list[str] = []

    if learner.overdue_assignments >= 1:
        risk_score += 35
        reasons.append(f"{learner.overdue_assignments} overdue assignment(s)")

    if learner.failed_attempts >= 2:
        risk_score += 30
        reasons.append(f"{learner.failed_attempts} failed assessment attempts")

    if learner.days_since_last_activity >= 14:
        risk_score += 25
        reasons.append(f"Inactive for {learner.days_since_last_activity} days")

    if learner.avg_assessment_pct is not None and learner.avg_assessment_pct < 60:
        risk_score += 20
        reasons.append(f"Low assessment average ({learner.avg_assessment_pct:.1f}%)")

    if learner.progress_pct < 35 and (
        learner.avg_assessment_pct is not None and learner.avg_assessment_pct < 65
    ):
        risk_score += 25
        reasons.append("Slow progress paired with below-threshold assessment performance")

    risk_score = min(100, risk_score)
    if risk_score >= 55:
        level = "high"
    elif risk_score >= 30:
        level = "medium"
    else:
        level = "low"

    return AtRiskLearner(
        user_id=learner.user_id,
        full_name=learner.full_name,
        email=learner.email,
        course_id=learner.course_id,
        course_title=learner.course_title,
        risk_level=level,  # type: ignore[arg-type]
        risk_score=risk_score,
        risk_reasons=reasons,
        progress_pct=round(learner.progress_pct, 2),
        avg_assessment_pct=round(learner.avg_assessment_pct, 2)
        if learner.avg_assessment_pct is not None
        else None,
    )


def compute_cohort_analytics(payload: CohortAnalyticsRequest) -> CohortAnalyticsResponse:
    learners = [l for l in payload.learners if l.enrollment_status != "cancelled"]
    if not learners:
        return CohortAnalyticsResponse(
            total_enrollments=0,
            overall_completion_rate_pct=0.0,
            average_progress_pct=0.0,
            average_assessment_pct=None,
            at_risk_count=0,
            high_risk_count=0,
            courses=[],
            score_distribution=[
                ScoreDistributionBucket(label="0-49%", count=0),
                ScoreDistributionBucket(label="50-69%", count=0),
                ScoreDistributionBucket(label="70-84%", count=0),
                ScoreDistributionBucket(label="85-100%", count=0),
            ],
            at_risk_learners=[],
            rule_explanation=AT_RISK_RULES,
        )

    by_course: dict[str, list[LearnerSnapshot]] = defaultdict(list)
    for item in learners:
        by_course[item.course_id].append(item)

    courses: list[CourseCompletionSummary] = []
    for course_id, group in by_course.items():
        completed = sum(1 for x in group if x.enrollment_status == "completed")
        active = sum(1 for x in group if x.enrollment_status == "active")
        avg_prog = round(sum(x.progress_pct for x in group) / len(group), 2)
        scores = [x.avg_assessment_pct for x in group if x.avg_assessment_pct is not None]
        avg_score = round(sum(scores) / len(scores), 2) if scores else None
        courses.append(
            CourseCompletionSummary(
                course_id=course_id,
                course_title=group[0].course_title,
                total_enrolled=len(group),
                completed_count=completed,
                active_count=active,
                completion_rate_pct=round((completed / len(group)) * 100.0, 2),
                avg_progress_pct=avg_prog,
                avg_assessment_pct=avg_score,
            )
        )

    courses.sort(key=lambda c: c.total_enrolled, reverse=True)

    buckets = {"0-49%": 0, "50-69%": 0, "70-84%": 0, "85-100%": 0}
    all_scores: list[float] = []
    risk_results: list[AtRiskLearner] = []

    for learner in learners:
        if learner.avg_assessment_pct is not None:
            s = learner.avg_assessment_pct
            all_scores.append(s)
            if s < 50:
                buckets["0-49%"] += 1
            elif s < 70:
                buckets["50-69%"] += 1
            elif s < 85:
                buckets["70-84%"] += 1
            else:
                buckets["85-100%"] += 1

        evaluated = evaluate_learner_risk(learner)
        if evaluated.risk_level in {"medium", "high"}:
            risk_results.append(evaluated)

    risk_results.sort(key=lambda r: r.risk_score, reverse=True)
    completed_total = sum(1 for x in learners if x.enrollment_status == "completed")

    return CohortAnalyticsResponse(
        total_enrollments=len(learners),
        overall_completion_rate_pct=round((completed_total / len(learners)) * 100.0, 2),
        average_progress_pct=round(sum(x.progress_pct for x in learners) / len(learners), 2),
        average_assessment_pct=round(sum(all_scores) / len(all_scores), 2) if all_scores else None,
        at_risk_count=len(risk_results),
        high_risk_count=sum(1 for r in risk_results if r.risk_level == "high"),
        courses=courses,
        score_distribution=[
            ScoreDistributionBucket(label=label, count=count)
            for label, count in buckets.items()
        ],
        at_risk_learners=risk_results,
        rule_explanation=AT_RISK_RULES,
    )
