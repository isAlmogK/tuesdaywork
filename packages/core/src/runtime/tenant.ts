import { sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client.ts";

export function withAccount<T>(db: Db, accountId: string, fn: (tx: Tx) => Promise<T>, opts: { userId?: string } = {}): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.account_id', ${accountId}, true)`);
    // The person acting: row-level security on per-person tables (google_calendar_connections) reads it.
    await tx.execute(sql`select set_config('app.user_id', ${opts.userId ?? ""}, true)`);
    await tx.execute(sql`set local role tuesday_app`);
    return fn(tx);
  });
}
