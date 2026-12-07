const REDACTED_KEYS = new Set([
  "password",
  "passwordHash",
  "password_hash",
  "token",
  "refreshToken",
  "accessToken",
  "authorization",
  "secret",
  "apiKey",
]);

function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitize);
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = REDACTED_KEYS.has(k) ? "[REDACTED]" : sanitize(v);
    }
    return out;
  }
  return value;
}

export const metrics = {
  requestsTotal: 0,
  errorsTotal: 0,
  jobsEnqueued: 0,
  jobsCompleted: 0,
  jobsFailed: 0,
  jobsDeadLettered: 0,
  avgLatencyMs: 0,
};

export function recordRequestMetric(durationMs: number, statusCode: number): void {
  metrics.requestsTotal += 1;
  if (statusCode >= 500) {
    metrics.errorsTotal += 1;
  }
  const n = metrics.requestsTotal;
  metrics.avgLatencyMs = Number(
    (((metrics.avgLatencyMs * (n - 1)) + durationMs) / n).toFixed(2)
  );
}

export const logger = {
  info(message: string, meta: Record<string, unknown> = {}): void {
    console.log(
      JSON.stringify({
        level: "info",
        timestamp: new Date().toISOString(),
        message,
        ...(sanitize(meta) as Record<string, unknown>),
      })
    );
  },
  warn(message: string, meta: Record<string, unknown> = {}): void {
    console.warn(
      JSON.stringify({
        level: "warn",
        timestamp: new Date().toISOString(),
        message,
        ...(sanitize(meta) as Record<string, unknown>),
      })
    );
  },
  error(message: string, meta: Record<string, unknown> = {}): void {
    console.error(
      JSON.stringify({
        level: "error",
        timestamp: new Date().toISOString(),
        message,
        ...(sanitize(meta) as Record<string, unknown>),
      })
    );
  },
};
