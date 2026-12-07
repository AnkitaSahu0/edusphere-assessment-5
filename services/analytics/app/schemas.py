from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field, field_validator


class QuestionDefinition(BaseModel):
    id: str = Field(..., min_length=1)
    type: Literal["single_choice", "multi_choice"] = "single_choice"
    prompt: str = Field(..., min_length=1)
    options: list[str] = Field(..., min_length=2)
    correct_answers: list[str] = Field(..., min_length=1)
    points: float = Field(..., gt=0)


class McqGradeRequest(BaseModel):
    questions: list[QuestionDefinition] = Field(..., min_length=1)
    answers: dict[str, list[str] | str] = Field(default_factory=dict)
    passing_score_pct: float = Field(default=70.0, ge=1.0, le=100.0)


class QuestionBreakdown(BaseModel):
    question_id: str
    is_correct: bool
    awarded_points: float
    max_points: float
    expected: list[str]
    submitted: list[str]


class McqGradeResponse(BaseModel):
    score_points: float
    max_points: float
    score_pct: float
    passed: bool
    breakdown: list[QuestionBreakdown]


class RubricCriterion(BaseModel):
    id: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    max_points: float = Field(..., gt=0)


class CriterionScoreInput(BaseModel):
    criterion_id: str = Field(..., min_length=1)
    awarded_points: float = Field(..., ge=0)
    comment: str = ""


class RubricAggregateRequest(BaseModel):
    criteria: list[RubricCriterion] = Field(..., min_length=1)
    scores: list[CriterionScoreInput] = Field(..., min_length=1)
    passing_score_pct: float = Field(default=70.0, ge=1.0, le=100.0)
    is_late: bool = False
    late_penalty_pct: float = Field(default=0.0, ge=0.0, le=100.0)


class RubricAggregateResponse(BaseModel):
    raw_points: float
    penalty_points: float
    total_score: float
    max_score: float
    score_pct: float
    passed: bool


class CsvQuestionImportRequest(BaseModel):
    csv_content: str = Field(..., min_length=1, max_length=2_000_000)


class CsvImportError(BaseModel):
    row_number: int
    reason: str


class CsvQuestionImportResponse(BaseModel):
    imported_count: int
    error_count: int
    questions: list[QuestionDefinition]
    errors: list[CsvImportError]


class AssignmentMetadataRequest(BaseModel):
    filename: str = Field(..., min_length=1)
    size_bytes: int = Field(..., ge=0)
    content_type: str = Field(..., min_length=1)
    submitted_at_iso: str
    due_at_iso: str | None = None
    allow_late: bool = True
    max_size_bytes: int = Field(default=25 * 1024 * 1024, gt=0)
    content_sha256: str | None = None


class AssignmentMetadataResponse(BaseModel):
    valid: bool
    is_late: bool
    minutes_late: int
    extension: str
    errors: list[str]


class CertificatePrepRequest(BaseModel):
    certificate_code: str = Field(..., min_length=6)
    recipient_name: str = Field(..., min_length=1)
    recipient_email: str = Field(..., min_length=3)
    course_title: str = Field(..., min_length=1)
    final_score_pct: float = Field(..., ge=0.0, le=100.0)
    issued_at_iso: str
    instructor_name: str = "Orion LMS Faculty"


class CertificatePrepResponse(BaseModel):
    certificate_code: str
    recipient_name: str
    course_title: str
    final_score_pct: float
    grade_band: str
    issued_date_display: str
    verification_digest: str
    instructor_name: str


class LearnerSnapshot(BaseModel):
    user_id: str
    full_name: str
    email: str
    course_id: str
    course_title: str
    progress_pct: float = Field(..., ge=0.0, le=100.0)
    avg_assessment_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    failed_attempts: int = Field(default=0, ge=0)
    overdue_assignments: int = Field(default=0, ge=0)
    days_since_last_activity: int = Field(default=0, ge=0)
    enrollment_status: Literal["pending_payment", "active", "completed", "cancelled"] = "active"

    @field_validator("full_name", "course_title")
    @classmethod
    def non_blank(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("must not be blank")
        return stripped


class CohortAnalyticsRequest(BaseModel):
    learners: list[LearnerSnapshot] = Field(default_factory=list)


class AtRiskLearner(BaseModel):
    user_id: str
    full_name: str
    email: str
    course_id: str
    course_title: str
    risk_level: Literal["low", "medium", "high"]
    risk_score: int
    risk_reasons: list[str]
    progress_pct: float
    avg_assessment_pct: float | None


class CourseCompletionSummary(BaseModel):
    course_id: str
    course_title: str
    total_enrolled: int
    completed_count: int
    active_count: int
    completion_rate_pct: float
    avg_progress_pct: float
    avg_assessment_pct: float | None


class ScoreDistributionBucket(BaseModel):
    label: str
    count: int


class CohortAnalyticsResponse(BaseModel):
    total_enrollments: int
    overall_completion_rate_pct: float
    average_progress_pct: float
    average_assessment_pct: float | None
    at_risk_count: int
    high_risk_count: int
    courses: list[CourseCompletionSummary]
    score_distribution: list[ScoreDistributionBucket]
    at_risk_learners: list[AtRiskLearner]
    rule_explanation: dict[str, Any]
