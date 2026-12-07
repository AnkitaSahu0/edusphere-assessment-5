from __future__ import annotations

import os
import time
import uuid

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.responses import JSONResponse

from .analytics import compute_cohort_analytics
from .grading import (
    aggregate_rubric_scores,
    grade_mcq_deterministic,
    parse_questions_csv,
    prepare_certificate_data,
    validate_assignment_metadata,
)
from .schemas import (
    AssignmentMetadataRequest,
    AssignmentMetadataResponse,
    CertificatePrepRequest,
    CertificatePrepResponse,
    CohortAnalyticsRequest,
    CohortAnalyticsResponse,
    CsvQuestionImportRequest,
    CsvQuestionImportResponse,
    McqGradeRequest,
    McqGradeResponse,
    RubricAggregateRequest,
    RubricAggregateResponse,
)

app = FastAPI(
    title="EduSphere Grading & Learning Analytics Service",
    version="1.0.0",
    description="Deterministic MCQ grading, rubric aggregation, CSV imports, certificate prep, and cohort analytics.",
)


def verify_service_key(x_service_key: str | None = Header(default=None)) -> None:
    expected = os.getenv("ANALYTICS_API_KEY", "").strip()
    if expected and x_service_key != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service key",
        )


@app.middleware("http")
async def request_context_middleware(request: Request, call_next):
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        return JSONResponse(
            status_code=500,
            content={"error": "internal_server_error", "request_id": request_id},
        )
    response.headers["x-request-id"] = request_id
    response.headers["x-response-time-ms"] = f"{(time.perf_counter() - started) * 1000:.2f}"
    return response


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "service": "edusphere-analytics"}


@app.get("/ready")
def ready() -> dict[str, str]:
    return {"status": "ready", "service": "edusphere-analytics"}


@app.post(
    "/api/v1/grade/mcq",
    response_model=McqGradeResponse,
    dependencies=[Depends(verify_service_key)],
)
def grade_mcq_endpoint(payload: McqGradeRequest) -> McqGradeResponse:
    return grade_mcq_deterministic(payload)


@app.post(
    "/api/v1/grade/rubric",
    response_model=RubricAggregateResponse,
    dependencies=[Depends(verify_service_key)],
)
def grade_rubric_endpoint(payload: RubricAggregateRequest) -> RubricAggregateResponse:
    try:
        return aggregate_rubric_scores(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post(
    "/api/v1/content/import-csv",
    response_model=CsvQuestionImportResponse,
    dependencies=[Depends(verify_service_key)],
)
def import_csv_endpoint(payload: CsvQuestionImportRequest) -> CsvQuestionImportResponse:
    try:
        return parse_questions_csv(payload.csv_content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post(
    "/api/v1/assignments/validate-metadata",
    response_model=AssignmentMetadataResponse,
    dependencies=[Depends(verify_service_key)],
)
def validate_assignment_endpoint(payload: AssignmentMetadataRequest) -> AssignmentMetadataResponse:
    try:
        return validate_assignment_metadata(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post(
    "/api/v1/certificates/prepare",
    response_model=CertificatePrepResponse,
    dependencies=[Depends(verify_service_key)],
)
def prepare_certificate_endpoint(payload: CertificatePrepRequest) -> CertificatePrepResponse:
    try:
        return prepare_certificate_data(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post(
    "/api/v1/analytics/cohort",
    response_model=CohortAnalyticsResponse,
    dependencies=[Depends(verify_service_key)],
)
def cohort_analytics_endpoint(payload: CohortAnalyticsRequest) -> CohortAnalyticsResponse:
    return compute_cohort_analytics(payload)
