import { neon, NeonQueryFunction } from "@neondatabase/serverless";
import fs from "node:fs";
import path from "node:path";

let client: NeonQueryFunction<false, false> | null = null;

export function hasDb() {
  return !!process.env.DATABASE_URL;
}

function getClient() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured");
  if (!client) client = neon(process.env.DATABASE_URL);
  return client;
}

/** Run one parameterised statement and return its rows. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const rows = await getClient().query(text, params);
  return rows as T[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function one<T = any>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

/** Apply db/migrations/*.sql in order, once each. */
export async function migrate(): Promise<string[]> {
  await q(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const dir = path.join(process.cwd(), "db", "migrations");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const done = new Set((await q<{ name: string }>(`SELECT name FROM schema_migrations`)).map((r) => r.name));
  const applied: string[] = [];
  for (const f of files) {
    if (done.has(f)) continue;
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    const statements = text
      .split(/;\s*(?:\r?\n|$)/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of statements) await q(s);
    await q(`INSERT INTO schema_migrations(name) VALUES ($1)`, [f]);
    applied.push(f);
  }
  return applied;
}
