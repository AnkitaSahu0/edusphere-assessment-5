import fs from "node:fs";
import path from "node:path";
import { DatabaseClient, getDb } from "./client.js";
import { INITIAL_SCHEMA_SQL } from "./migrations/initialSchemaSql.js";
import { logger } from "../utils/logger.js";

export async function runMigrations(db: DatabaseClient = getDb()): Promise<string[]> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const candidateDir = path.join(__dirname, "migrations");
  const fallbackDir = path.resolve(__dirname, "../../src/db/migrations");
  const migrationsDir = fs.existsSync(candidateDir)
    ? candidateDir
    : fs.existsSync(fallbackDir)
    ? fallbackDir
    : null;

  const migrationEntries: Array<{ name: string; sql: string }> = migrationsDir
    ? fs
        .readdirSync(migrationsDir)
        .filter((f) => f.endsWith(".sql"))
        .sort()
        .map((file) => ({
          name: file,
          sql: fs.readFileSync(path.join(migrationsDir, file), "utf-8"),
        }))
    : [{ name: "001_initial_schema.sql", sql: INITIAL_SCHEMA_SQL }];

  const applied: string[] = [];
  for (const entry of migrationEntries) {
    const existing = await db.query<{ name: string }>(
      "SELECT name FROM _migrations WHERE name = $1",
      [entry.name]
    );
    if (existing.rows.length > 0) {
      continue;
    }

    const withoutLineComments = entry.sql.replace(/^\s*--.*$/gm, "");
    await db.transaction(async (tx) => {
      const statements = withoutLineComments
        .split(/;\s*\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      for (const stmt of statements) {
        await tx.query(stmt);
      }
      await tx.query("INSERT INTO _migrations (name) VALUES ($1)", [entry.name]);
    });
    applied.push(entry.name);
    logger.info("Applied database migration", { migration: entry.name });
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
