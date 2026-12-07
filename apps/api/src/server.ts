import { createApp } from "./app.js";
import { config } from "./config/env.js";
import { getDb } from "./db/client.js";
import { runMigrations } from "./db/migrate.js";
import { seedIfEmpty } from "./db/seed.js";
import {
  processDueDatabaseJobs,
  startQueueSubsystem,
  stopQueueSubsystem,
} from "./jobs/queueService.js";
import { logger } from "./utils/logger.js";

async function bootstrap() {
  await runMigrations();
  await seedIfEmpty();
  await startQueueSubsystem();

  const app = createApp();
  const server = app.listen(config.port, config.host, () => {
    logger.info("EduSphere API server listening", {
      host: config.host,
      port: config.port,
      dbDriver: getDb().driver,
    });
  });

  // Periodic lightweight local job processor when Redis/separate worker is not active
  const jobTimer = setInterval(() => {
    processDueDatabaseJobs(10).catch((err) => {
      logger.warn("Background job tick warning", { error: String(err) });
    });
  }, 5000);

  const gracefulShutdown = async (signal: string) => {
    logger.info("Received shutdown signal", { signal });
    clearInterval(jobTimer);
    server.close(async () => {
      await stopQueueSubsystem();
      await getDb().close();
      logger.info("EduSphere API shutdown complete");
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
}

bootstrap().catch(async (err) => {
  logger.error("Failed to start EduSphere API", {
    error: err instanceof Error ? err.message : String(err),
  });
  await getDb().close();
  process.exit(1);
});
