import { eq, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Tx } from "../db/client.ts";

/** A transaction for one team plus its own() filter. An ActionContext is one; the engine builds one with ownTx. */
export interface OwnTx { tx: Tx; accountId: string; own(table: { accountId: AnyPgColumn }): SQL }

export const ownTx = (tx: Tx, accountId: string): OwnTx => ({ tx, accountId, own: (table) => eq(table.accountId, accountId) });
