import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, "../../../../.env");
dotenv.config({ path: rootEnvPath });
dotenv.config();

export interface AppConfig {
  nodeEnv: string;
  port: number;
  host: string;
  corsOrigin: string;
  databaseUrl: string;
  redisUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  jwtAccessTtl: string;
  jwtRefreshTtl: string;
  videoSigningSecret: string;
  paymentWebhookSecret: string;
  analyticsServiceUrl: string;
  analyticsApiKey: string;
  analyticsTimeoutMs: number;
  storageLocalDir: string;
  emailFrom: string;
}

export function loadConfig(): AppConfig {
  const nodeEnv = process.env.NODE_ENV || "development";
  const isVercel = Boolean(process.env.VERCEL);
  const databaseUrl =
    process.env.DATABASE_URL ||
    (isVercel ? "pglite:///tmp/edusphere-data" : "pglite://./data/edusphere");

  const jwtAccessSecret =
    process.env.JWT_ACCESS_SECRET || "edusphere-dev-access-secret-key-min-32-chars";
  const jwtRefreshSecret =
    process.env.JWT_REFRESH_SECRET || "edusphere-dev-refresh-secret-key-min-32-chars";

  if (
    nodeEnv === "production" &&
    !isVercel &&
    (jwtAccessSecret.includes("replace-with") || jwtRefreshSecret.includes("replace-with"))
  ) {
    throw new Error("Production JWT secrets must be explicitly configured.");
  }

  return {
    nodeEnv,
    port: Number(process.env.API_PORT || 4000),
    host: process.env.API_HOST || "0.0.0.0",
    corsOrigin: process.env.CORS_ORIGIN || "http://localhost:3000",
    databaseUrl,
    redisUrl: process.env.REDIS_URL || "",
    jwtAccessSecret,
    jwtRefreshSecret,
    jwtAccessTtl: process.env.JWT_ACCESS_TTL || "15m",
    jwtRefreshTtl: process.env.JWT_REFRESH_TTL || "7d",
    videoSigningSecret:
      process.env.VIDEO_SIGNING_SECRET || "edusphere-dev-video-hmac-secret-32chars",
    paymentWebhookSecret:
      process.env.PAYMENT_WEBHOOK_SECRET || "edusphere-dev-webhook-hmac-secret-32chars",
    analyticsServiceUrl: process.env.ANALYTICS_SERVICE_URL || "http://127.0.0.1:8000",
    analyticsApiKey: process.env.ANALYTICS_API_KEY || "",
    analyticsTimeoutMs: Number(process.env.ANALYTICS_TIMEOUT_MS || 5000),
    storageLocalDir:
      process.env.STORAGE_LOCAL_DIR || (isVercel ? "/tmp/edusphere-storage" : "./storage"),
    emailFrom: process.env.EMAIL_FROM || "noreply@edusphere.orionlms.local",
  };
}

export const config = loadConfig();
