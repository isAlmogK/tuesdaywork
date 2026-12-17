import { displayName } from "@/columns/people/value";
import type { Member } from "@/lib/types";

export interface MentionQuery { start: number; query: string }

/** The @query being typed just before the caret, or null. */
export function mentionQuery(text: string, caret: number): MentionQuery | null {
  const match = /(?:^|\s)@([\p{L}\p{N}._-]*)$/u.exec(text.slice(0, caret));
  if (!match) return null;
  const query = match[1] ?? "";
  return { start: caret - query.length - 1, query };
}

export function insertMention(text: string, start: number, caret: number, name: string): { text: string; caret: number } {
  const after = text.slice(caret);
  const insert = after.startsWith(" ") ? `@${name}` : `@${name} `;
  return { text: text.slice(0, start) + insert + after, caret: start + insert.length };
}

export function filterMembers(members: Member[], query: string): Member[] {
  const q = query.toLowerCase();
  return members.filter((m) => displayName(m).toLowerCase().split(/\s+/).some((word) => word.startsWith(q)) || m.email.toLowerCase().startsWith(q));
}

export function mentionedIds(text: string, picked: { userId: string; name: string }[]): string[] {
  return [...new Set(picked.filter((p) => text.includes(`@${p.name}`)).map((p) => p.userId))];
}
