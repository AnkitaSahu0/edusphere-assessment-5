from __future__ import annotations

import csv
import hashlib
import io
from datetime import datetime, timezone
from pathlib import PurePosixPath

from .schemas import (
    AssignmentMetadataRequest,
    AssignmentMetadataResponse,
    CertificatePrepRequest,
    CertificatePrepResponse,
    CsvImportError,
    CsvQuestionImportResponse,
    McqGradeRequest,
    McqGradeResponse,
    QuestionBreakdown,
    QuestionDefinition,
    RubricAggregateRequest,
    RubricAggregateResponse,
)

ALLOWED_EXTENSIONS = {".pdf", ".docx", ".txt", ".md", ".zip", ".csv", ".py", ".ts", ".json"}


def _normalize_answers(raw: list[str] | str | None) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, str):
        val = raw.strip()
        return [val] if val else []
    return sorted({str(item).strip() for item in raw if str(item).strip()})


def grade_mcq_deterministic(payload: McqGradeRequest) -> McqGradeResponse:
    """Deterministically grade single-choice and multi-choice MCQs."""
    breakdown: list[QuestionBreakdown] = []
    score_points = 0.0
    max_points = 0.0

    for q in payload.questions:
        max_points += q.points
        expected = sorted({ans.strip() for ans in q.correct_answers})
        submitted = _normalize_answers(payload.answers.get(q.id))

        if q.type == "single_choice":
            is_correct = len(submitted) == 1 and len(expected) == 1 and submitted[0] == expected[0]
            awarded = q.points if is_correct else 0.0
        else:
            # Multi-choice: exact match gets full points; partial credit only if no wrong option chosen
            expected_set = set(expected)
            submitted_set = set(submitted)
            is_correct = expected_set == submitted_set
            if is_correct:
                awarded = q.points
            elif submitted_set and submitted_set.issubset(expected_set):
                awarded = round(q.points * (len(submitted_set) / len(expected_set)), 2)
            else:
                awarded = 0.0

        score_points += awarded
        breakdown.append(
            QuestionBreakdown(
                question_id=q.id,
                is_correct=is_correct,
                awarded_points=round(awarded, 2),
                max_points=round(q.points, 2),
                expected=expected,
                submitted=submitted,
            )
        )

    score_pct = round((score_points / max_points) * 100.0, 2) if max_points > 0 else 0.0
    return McqGradeResponse(
        score_points=round(score_points, 2),
        max_points=round(max_points, 2),
        score_pct=score_pct,
        passed=score_pct >= payload.passing_score_pct,
        breakdown=breakdown,
    )


def aggregate_rubric_scores(payload: RubricAggregateRequest) -> RubricAggregateResponse:
    """Validate and aggregate criterion scores with optional late penalty."""
    criteria_map = {c.id: c for c in payload.criteria}
    seen_ids: set[str] = set()
    raw_points = 0.0
    max_score = sum(c.max_points for c in payload.criteria)

    for score in payload.scores:
        if score.criterion_id not in criteria_map:
            raise ValueError(f"Unknown rubric criterion: {score.criterion_id}")
        if score.criterion_id in seen_ids:
            raise ValueError(f"Duplicate score for criterion: {score.criterion_id}")
        seen_ids.add(score.criterion_id)
        criterion = criteria_map[score.criterion_id]
        if score.awarded_points > criterion.max_points:
            raise ValueError(
                f"Awarded points ({score.awarded_points}) exceed max ({criterion.max_points}) for {score.criterion_id}"
            )
        raw_points += score.awarded_points

    if len(seen_ids) != len(criteria_map):
        missing = sorted(set(criteria_map.keys()) - seen_ids)
        raise ValueError(f"Missing rubric scores for criteria: {', '.join(missing)}")

    penalty_points = round(raw_points * (payload.late_penalty_pct / 100.0), 2) if payload.is_late else 0.0
    total_score = max(0.0, round(raw_points - penalty_points, 2))
    score_pct = round((total_score / max_score) * 100.0, 2) if max_score > 0 else 0.0

    return RubricAggregateResponse(
        raw_points=round(raw_points, 2),
        penalty_points=penalty_points,
        total_score=total_score,
        max_score=round(max_score, 2),
        score_pct=score_pct,
        passed=score_pct >= payload.passing_score_pct,
    )


def parse_questions_csv(csv_content: str) -> CsvQuestionImportResponse:
    """
    Parse a CSV question bank.
    Expected header: id,type,prompt,options,correct_answers,points
    where options and correct_answers are pipe-separated (`|`).
    """
    reader = csv.DictReader(io.StringIO(csv_content.strip()))
    required_cols = {"id", "type", "prompt", "options", "correct_answers", "points"}
    if not reader.fieldnames or not required_cols.issubset({col.strip() for col in reader.fieldnames}):
        raise ValueError(
            "CSV header must include columns: id,type,prompt,options,correct_answers,points"
        )

    questions: list[QuestionDefinition] = []
    errors: list[CsvImportError] = []
    seen_ids: set[str] = set()

    for idx, row in enumerate(reader, start=2):
        try:
            qid = (row.get("id") or "").strip()
            qtype = (row.get("type") or "single_choice").strip()
            prompt = (row.get("prompt") or "").strip()
            options = [opt.strip() for opt in (row.get("options") or "").split("|") if opt.strip()]
            correct = [ans.strip() for ans in (row.get("correct_answers") or "").split("|") if ans.strip()]
            points = float((row.get("points") or "0").strip())

            if not qid or qid in seen_ids:
                raise ValueError("Duplicate or missing question id")
            if qtype not in {"single_choice", "multi_choice"}:
                raise ValueError(f"Unsupported type '{qtype}'")
            if len(options) < 2:
                raise ValueError("At least 2 pipe-separated options required")
            if not set(correct).issubset(set(options)):
                raise ValueError("correct_answers must be a subset of options")
            if qtype == "single_choice" and len(correct) != 1:
                raise ValueError("single_choice requires exactly 1 correct answer")

            seen_ids.add(qid)
            questions.append(
                QuestionDefinition(
                    id=qid,
                    type=qtype,  # type: ignore[arg-type]
                    prompt=prompt,
                    options=options,
                    correct_answers=correct,
                    points=points,
                )
            )
        except Exception as exc:
            errors.append(CsvImportError(row_number=idx, reason=str(exc)))

    return CsvQuestionImportResponse(
        imported_count=len(questions),
        error_count=len(errors),
        questions=questions,
        errors=errors,
    )


def validate_assignment_metadata(payload: AssignmentMetadataRequest) -> AssignmentMetadataResponse:
    errors: list[str] = []
    ext = PurePosixPath(payload.filename.lower()).suffix
    if ext not in ALLOWED_EXTENSIONS:
        errors.append(f"Unsupported file extension '{ext or 'none'}'")
    if payload.size_bytes > payload.max_size_bytes:
        errors.append(f"File exceeds max allowed size of {payload.max_size_bytes} bytes")
    if payload.content_sha256 is not None and len(payload.content_sha256) != 64:
        errors.append("Invalid SHA-256 digest length")

    submitted_dt = datetime.fromisoformat(payload.submitted_at_iso.replace("Z", "+00:00"))
    is_late = False
    minutes_late = 0

    if payload.due_at_iso:
        due_dt = datetime.fromisoformat(payload.due_at_iso.replace("Z", "+00:00"))
        if submitted_dt > due_dt:
            is_late = True
            minutes_late = max(1, int((submitted_dt - due_dt).total_seconds() // 60))
            if not payload.allow_late:
                errors.append("Late submissions are not allowed past the deadline")

    return AssignmentMetadataResponse(
        valid=len(errors) == 0,
        is_late=is_late,
        minutes_late=minutes_late,
        extension=ext,
        errors=errors,
    )


def prepare_certificate_data(payload: CertificatePrepRequest) -> CertificatePrepResponse:
    dt = datetime.fromisoformat(payload.issued_at_iso.replace("Z", "+00:00")).astimezone(timezone.utc)
    if payload.final_score_pct >= 90:
        band = "Distinction"
    elif payload.final_score_pct >= 80:
        band = "Merit"
    else:
        band = "Pass"

    canonical = (
        f"{payload.certificate_code}|{payload.recipient_email.lower()}|"
        f"{payload.course_title}|{payload.final_score_pct:.2f}|{dt.strftime('%Y-%m-%d')}"
    )
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24].upper()

    return CertificatePrepResponse(
        certificate_code=payload.certificate_code,
        recipient_name=payload.recipient_name.strip(),
        course_title=payload.course_title.strip(),
        final_score_pct=round(payload.final_score_pct, 2),
        grade_band=band,
        issued_date_display=dt.strftime("%B %d, %Y"),
        verification_digest=digest,
        instructor_name=payload.instructor_name.strip(),
    )
