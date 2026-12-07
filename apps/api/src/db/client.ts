import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { config } from "../config/env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface QueryResultRow {
  [key: string]: unknown;
}

export interface DbExecutor {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number }>;
}

export interface DatabaseClient extends DbExecutor {
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  isReady(): Promise<boolean>;
  readonly driver: "pg" | "pglite";
}

function createPgClient(connectionString: string): DatabaseClient {
  const pool = new pg.Pool({
    connectionString,
    max: 15,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  return {
    driver: "pg",
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
      const res = await pool.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
    },
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const executor: DbExecutor = {
          async query<R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
            const res = await client.query<R>(sql, params);
            return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
          },
        };
        const result = await fn(executor);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
    async isReady(): Promise<boolean> {
      const res = await pool.query("SELECT 1 AS ok");
      return res.rows.length === 1;
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

function createPgliteClient(databaseUrl: string): DatabaseClient {
  let pglite: PGlite;
  if (databaseUrl === "memory://") {
    pglite = new PGlite();
  } else {
    const rawPath = databaseUrl.replace(/^pglite:\/\//, "");
    const resolved = path.isAbsolute(rawPath)
      ? rawPath
      : path.resolve(__dirname, "../..", rawPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    pglite = new PGlite(resolved);
  }

  let txQueue = Promise.resolve();

  return {
    driver: "pglite",
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
      await pglite.waitReady;
      const res = await pglite.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    },
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      // Serialize transactions in single-process PGlite to prevent interleaved BEGIN/COMMIT
      const run = txQueue.then(async () => {
        await pglite.waitReady;
        return pglite.transaction(async (tx) => {
          const executor: DbExecutor = {
            async query<R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []) {
              const res = await tx.query<R>(sql, params);
              return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
            },
          };
          return fn(executor);
        });
      });
      txQueue = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
    async isReady(): Promise<boolean> {
      await pglite.waitReady;
      const res = await pglite.query("SELECT 1 AS ok");
      return res.rows.length === 1;
    },
    async close(): Promise<void> {
      await pglite.close();
    },
  };
}

export function createDatabase(databaseUrl = config.databaseUrl): DatabaseClient {
  if (databaseUrl.startsWith("postgres://") || databaseUrl.startsWith("postgresql://")) {
    return createPgClient(databaseUrl);
  }
  return createPgliteClient(databaseUrl);
}

let activeDb: DatabaseClient | null = null;

export function getDb(): DatabaseClient {
  if (!activeDb) {
    activeDb = createDatabase();
  }
  return activeDb;
}

export function setDb(client: DatabaseClient): void {
  activeDb = client;
}
