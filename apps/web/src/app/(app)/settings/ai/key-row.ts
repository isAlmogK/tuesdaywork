import type { ActionOutput } from "@tuesday/core";
import { day } from "../connect/rows";

export type SavedKey = NonNullable<ActionOutput<"settings.getAi">["key"]>;

/** The saved key's row: its last 4 characters (null when the server can't read it) and who added it on which day. */
export function keyRow(key: SavedKey): { ending: string | null; added: string | null } {
  const by = key.addedBy?.name.trim() || null;
  const on = key.addedAt ? day(key.addedAt) : null;
  const added = by && on ? `Added by ${by}, ${on}` : by ? `Added by ${by}` : on ? `Added ${on}` : null;
  return { ending: key.last4, added };
}
