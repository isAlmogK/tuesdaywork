import { eq } from "drizzle-orm";
import { type FileInfo, toFile } from "../actions/files.ts";
import { files } from "../db/schema/docs.ts";
import { notFound } from "../runtime/errors.ts";
import { type ActionCall, runAction, type RunDeps } from "../runtime/run.ts";
import { withAccount } from "../runtime/tenant.ts";

/**
 * A file and the key of its current bytes, for the app's download routes. files.get makes the checks. Not an action:
 * keys stay on the server.
 */
export async function openFile(deps: RunDeps, who: Omit<ActionCall, "name" | "input">, fileId: string): Promise<{ file: FileInfo; storageKey: string }> {
  await runAction(deps, { ...who, name: "files.get", input: { fileId } });
  // Read again as one row, so the size belongs to the key when someone saves in between.
  const [row] = await withAccount(deps.db, who.accountId, (tx) => tx.select().from(files).where(eq(files.id, fileId)));
  if (!row || row.accountId !== who.accountId) throw notFound("File");
  return { file: toFile(row), storageKey: row.storageKey };
}
