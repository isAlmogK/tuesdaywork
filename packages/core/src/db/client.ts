import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema/index.ts";

/** `max` caps the pool (5 on Vercel); `onPool` lets the host register it (Vercel's attachDatabasePool). */
export function createDb(url: string, opts: { max?: number; onPool?: (pool: Pool) => void } = {}) {
  const pool = new Pool({ connectionString: url, ...(opts.max ? { max: opts.max } : {}) });
  opts.onPool?.(pool);
  return drizzle({ client: pool, schema });
}

export type Db = ReturnType<typeof createDb>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
