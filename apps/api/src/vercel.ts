import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "./app.js";
import { runMigrations } from "./db/migrate.js";
import { seedIfEmpty } from "./db/seed.js";

const app = createApp();

let initPromise: Promise<void> | null = null;

function ensureInitialized(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      await runMigrations();
      await seedIfEmpty();
    })();
  }
  return initPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  await ensureInitialized();
  return app(req as never, res as never);
}
