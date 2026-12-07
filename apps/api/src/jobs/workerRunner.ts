import { getDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { logger } from "../utils/logger.js";
import {
  processDueDatabaseJobs,
  startQueueSubsystem,
  stopQueueSubsystem,
} from "./queueService.js";

async function main() {
  await runMigrations();
  await startQueueSubsystem();

  let running = true;
  const interval = setInterval(async () => {
    if (!running) return;
    try {
      const res = await processDueDatabaseJobs(25);
      if (res.processed > 0) {
        logger.info("Worker processed queued jobs", res);
      }
    } catch (err) {
      logger.error("Worker polling error", { error: String(err) });
    }
  }, 3000);

  const shutdown = async () => {
    running = false;
    clearInterval(interval);
    await stopQueueSubsystem();
    await getDb().close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  logger.error("Worker crashed", { error: String(err) });
  process.exit(1);
});
