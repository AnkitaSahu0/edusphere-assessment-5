import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config/env.js";
import { getDb } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { seedIfEmpty } from "./db/seed.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requestContext } from "./middleware/requestContext.js";
import { adminRouter } from "./modules/admin/adminRoutes.js";
import { analyticsRouter } from "./modules/analytics/analyticsRoutes.js";
import { assessmentRouter } from "./modules/assessments/assessmentRoutes.js";
import { assignmentRouter } from "./modules/assignments/assignmentRoutes.js";
import { authRouter } from "./modules/auth/authRoutes.js";
import { certificateRouter } from "./modules/certificates/certificateRoutes.js";
import { courseRouter } from "./modules/courses/courseRoutes.js";
import { enrollmentRouter } from "./modules/enrollments/enrollmentRoutes.js";
import { mediaRouter } from "./modules/media/mediaRoutes.js";
import { notificationRouter } from "./modules/notifications/notificationRoutes.js";
import { metrics } from "./utils/logger.js";

export function createApp() {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );
  const allowedOrigins = config.corsOrigin.split(",").map((s) => s.trim());
  app.use(
    cors({
      origin(origin, callback) {
        if (
          !origin ||
          allowedOrigins.includes(origin) ||
          origin.endsWith(".vercel.app")
        ) {
          return callback(null, true);
        }
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(requestContext);

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "edusphere-api",
      version: "1.0.0",
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get("/ready", async (_req, res) => {
    try {
      const dbOk = await getDb().isReady();
      if (!dbOk) {
        return res.status(503).json({ status: "degraded", db: false });
      }
      res.json({ status: "ready", db: true, driver: getDb().driver });
    } catch {
      res.status(503).json({ status: "degraded", db: false });
    }
  });

  app.get("/metrics", (_req, res) => {
    res.json({
      ...metrics,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryRssMb: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2)),
    });
  });

  app.get("/api-docs/openapi.yaml", (_req, res) => {
    const specPath = path.resolve(__dirname, "../../../docs/openapi.yaml");
    if (!fs.existsSync(specPath)) {
      return res.status(404).json({ error: "OpenAPI spec not found" });
    }
    res.setHeader("content-type", "text/yaml; charset=utf-8");
    res.send(fs.readFileSync(specPath, "utf-8"));
  });

  app.get("/api-docs", (_req, res) => {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>EduSphere API Reference</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.onload = () => {
      SwaggerUIBundle({ url: '/api-docs/openapi.yaml', dom_id: '#swagger-ui' });
    };
  </script>
</body>
</html>`);
  });

  const api = express.Router();
  api.use("/auth", authRouter);
  api.use("/courses", courseRouter);
  // Also mount lesson play route under /api/v1 directly for clean REST URLs
  api.use("/", courseRouter);
  api.use("/", enrollmentRouter);
  api.use("/", assessmentRouter);
  api.use("/", assignmentRouter);
  api.use("/", certificateRouter);
  api.use("/", mediaRouter);
  api.use("/", notificationRouter);
  api.use("/", analyticsRouter);
  api.use("/", adminRouter);

  app.use("/api/v1", api);

  app.use((_req, res) => {
    res.status(404).json({
      error: { code: "NOT_FOUND", message: "Endpoint not found" },
    });
  });

  app.use(errorHandler);
  return app;
}

let singletonApp: express.Express | null = null;
let serverlessInitPromise: Promise<void> | null = null;

function ensureServerlessInitialized(): Promise<void> {
  if (!serverlessInitPromise) {
    serverlessInitPromise = (async () => {
      await runMigrations();
      await seedIfEmpty();
    })();
  }
  return serverlessInitPromise;
}

export default async function vercelExpressHandler(
  req: express.Request,
  res: express.Response
) {
  await ensureServerlessInitialized();
  if (!singletonApp) {
    singletonApp = createApp();
  }
  return singletonApp(req, res);
}
