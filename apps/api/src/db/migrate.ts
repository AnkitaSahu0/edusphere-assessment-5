import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseClient, getDb } from "./client.js";
import { logger } from "../utils/logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function runMigrations(db: DatabaseClient = getDb()): Promise<string[]> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const candidateDir = path.join(__dirname, "migrations");
  const migrationsDir = fs.existsSync(candidateDir)
    ? candidateDir
    : path.resolve(__dirname, "../../src/db/migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const applied: string[] = [];
  for (const file of files) {
    const existing = await db.query<{ name: string }>(
      "SELECT name FROM _migrations WHERE name = $1",
      [file]
    );
    if (existing.rows.length > 0) {
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
    const withoutLineComments = sql.replace(/^\s*--.*$/gm, "");
    await db.transaction(async (tx) => {
      const statements = withoutLineComments
        .split(/;\s*\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      for (const stmt of statements) {
        await tx.query(stmt);
      }
      await tx.query("INSERT INTO _migrations (name) VALUES ($1)", [file]);
    });
    applied.push(file);
    logger.info("Applied database migration", { migration: file });
  }

  return applied;
}

if (process.argv[1] && process.argv[1].endsWith("migrate.ts")) {
  runMigrations()
    .then(async (applied) => {
      logger.info("Migration run finished", { appliedCount: applied.length });
      await getDb().close();
    })
    .catch(async (err) => {
      logger.error("Migration failed", { error: String(err) });
      await getDb().close();
      process.exit(1);
    });
}
