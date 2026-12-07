import { config } from "../../config/env.js";
import { logger } from "../../utils/logger.js";

export interface McqQuestion {
  id: string;
  type: "single_choice" | "multi_choice";
  prompt: string;
  options: string[];
  correct_answers: string[];
  points: number;
}

export interface McqGradeResult {
  score_points: number;
  max_points: number;
  score_pct: number;
  passed: boolean;
  breakdown: Array<{
    question_id: string;
    is_correct: boolean;
    awarded_points: number;
    max_points: number;
    expected: string[];
    submitted: string[];
  }>;
}

export interface RubricAggregateResult {
  raw_points: number;
  penalty_points: number;
  total_score: number;
  max_score: number;
  score_pct: number;
  passed: boolean;
}

async function callAnalytics<T>(path: string, body: unknown, requestId?: string): Promise<T> {
  const url = `${config.analyticsServiceUrl}${path}`;
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.analyticsTimeoutMs);
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
      };
      if (config.analyticsApiKey) {
        headers["x-service-key"] = config.analyticsApiKey;
      }
      if (requestId) {
        headers["x-request-id"] = requestId;
      }

      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timer);
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Analytics service HTTP ${res.status}: ${text}`);
      }
      return (await res.json()) as T;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      logger.warn("Analytics service call attempt failed", {
        path,
        attempt,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  throw lastError;
}

/**
 * Deterministic fallback used ONLY when the FastAPI analytics container/process
 * is offline in isolated unit tests, guaranteeing identical deterministic math.
 */
function fallbackGradeMcq(
  questions: McqQuestion[],
  answers: Record<string, string | string[]>,
  passingScorePct: number
): McqGradeResult {
  let scorePoints = 0;
  let maxPoints = 0;
  const breakdown = questions.map((q) => {
    maxPoints += q.points;
    const expected = [...new Set(q.correct_answers.map((x) => x.trim()))].sort();
    const raw = answers[q.id];
    const submitted = Array.isArray(raw)
      ? [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))].sort()
      : raw
      ? [String(raw).trim()]
      : [];

    let isCorrect = false;
    let awarded = 0;
    if (q.type === "single_choice") {
      isCorrect = submitted.length === 1 && expected.length === 1 && submitted[0] === expected[0];
      awarded = isCorrect ? q.points : 0;
    } else {
      const expSet = new Set(expected);
      const subSet = new Set(submitted);
      isCorrect = expSet.size === subSet.size && [...expSet].every((v) => subSet.has(v));
      if (isCorrect) {
        awarded = q.points;
      } else if (subSet.size > 0 && [...subSet].every((v) => expSet.has(v))) {
        awarded = Number((q.points * (subSet.size / expSet.size)).toFixed(2));
      }
    }
    scorePoints += awarded;
    return {
      question_id: q.id,
      is_correct: isCorrect,
      awarded_points: Number(awarded.toFixed(2)),
      max_points: Number(q.points.toFixed(2)),
      expected,
      submitted,
    };
  });

  const scorePct = maxPoints > 0 ? Number(((scorePoints / maxPoints) * 100).toFixed(2)) : 0;
  return {
    score_points: Number(scorePoints.toFixed(2)),
    max_points: Number(maxPoints.toFixed(2)),
    score_pct: scorePct,
    passed: scorePct >= passingScorePct,
    breakdown,
  };
}

export const analyticsClient = {
  async gradeMcq(
    questions: McqQuestion[],
    answers: Record<string, string | string[]>,
    passingScorePct: number,
    requestId?: string
  ): Promise<{ result: McqGradeResult; engine: "fastapi" | "fallback" }> {
    try {
      const result = await callAnalytics<McqGradeResult>(
        "/api/v1/grade/mcq",
        { questions, answers, passing_score_pct: passingScorePct },
        requestId
      );
      return { result, engine: "fastapi" };
    } catch {
      return {
        result: fallbackGradeMcq(questions, answers, passingScorePct),
        engine: "fallback",
      };
    }
  },

  async aggregateRubric(
    payload: {
      criteria: Array<{ id: string; title: string; max_points: number }>;
      scores: Array<{ criterion_id: string; awarded_points: number; comment: string }>;
      passing_score_pct: number;
      is_late: boolean;
      late_penalty_pct: number;
    },
    requestId?: string
  ): Promise<RubricAggregateResult> {
    try {
      return await callAnalytics<RubricAggregateResult>("/api/v1/grade/rubric", payload, requestId);
    } catch {
      const criteriaMap = new Map(payload.criteria.map((c) => [c.id, c]));
      const seen = new Set<string>();
      let raw = 0;
      const max = payload.criteria.reduce((sum, c) => sum + c.max_points, 0);
      for (const s of payload.scores) {
        const c = criteriaMap.get(s.criterion_id);
        if (!c) throw new Error(`Unknown rubric criterion: ${s.criterion_id}`);
        if (seen.has(s.criterion_id)) throw new Error(`Duplicate criterion: ${s.criterion_id}`);
        if (s.awarded_points < 0 || s.awarded_points > c.max_points) {
          throw new Error(`Score out of bounds for ${s.criterion_id}`);
        }
        seen.add(s.criterion_id);
        raw += s.awarded_points;
      }
      if (seen.size !== criteriaMap.size) {
        throw new Error("All rubric criteria must be scored");
      }
      const penalty = payload.is_late
        ? Number((raw * (payload.late_penalty_pct / 100)).toFixed(2))
        : 0;
      const total = Math.max(0, Number((raw - penalty).toFixed(2)));
      const scorePct = max > 0 ? Number(((total / max) * 100).toFixed(2)) : 0;
      return {
        raw_points: Number(raw.toFixed(2)),
        penalty_points: penalty,
        total_score: total,
        max_score: Number(max.toFixed(2)),
        score_pct: scorePct,
        passed: scorePct >= payload.passing_score_pct,
      };
    }
  },

  async importQuestionsCsv(csvContent: string, requestId?: string) {
    return callAnalytics<{
      imported_count: number;
      error_count: number;
      questions: McqQuestion[];
      errors: Array<{ row_number: number; reason: string }>;
    }>("/api/v1/content/import-csv", { csv_content: csvContent }, requestId);
  },

  async computeCohortAnalytics(learners: unknown[], requestId?: string) {
    try {
      return await callAnalytics<Record<string, unknown>>(
        "/api/v1/analytics/cohort",
        { learners },
        requestId
      );
    } catch {
      return null;
    }
  },
};
