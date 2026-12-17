// Copy for AI: an item, its subitems and its updates as one markdown text to paste into an AI chat.
import { displayValue, type BoardColumnShape, type BoardShape } from "@tuesday/core/automation-text";

type Values = Record<string, unknown>;

export interface AiCopyInput {
  item: { id: string; boardId: string; groupId: string; parentId: string | null; name: string; values: Values };
  board: { name: string; groups: { id: string; name: string }[] };
  /** Set for a subitem. */
  parentName?: string;
  columns: BoardColumnShape[];
  subitemColumns: BoardColumnShape[];
  members: { userId: string; name: string; email: string }[];
  subitems: { name: string; values: Values; done: boolean }[];
  /** Oldest first. */
  comments: { authorId: string | null; body: string; createdAt: string; files: { name: string }[] }[];
  /** The app's origin, for the item's link. */
  origin: string;
}

// Computed in the browser, so the item holds no value to copy.
const COMPUTED = new Set(["formula", "rollup", "progress", "item_id"]);

const nameOf = (m: { name: string; email: string }) => m.name.trim() || m.email;
const utc = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;

function fieldTexts(columns: BoardColumnShape[], values: Values, shape: BoardShape) {
  return columns
    .filter((c) => !COMPUTED.has(c.type))
    .map((c) => ({ title: c.title, text: displayValue(c, values[c.id], shape).trim() }))
    .filter((f) => f.text !== "");
}

export function itemForAi(input: AiCopyInput): string {
  const { item, board } = input;
  const shape: BoardShape = {
    name: board.name, groups: board.groups, columns: [...input.columns, ...input.subitemColumns],
    members: input.members.map((m) => ({ userId: m.userId, name: nameOf(m) })),
  };
  const group = board.groups.find((g) => g.id === item.groupId)?.name;
  const place = [`Board: ${board.name}`, group ? `Group: ${group}` : null, input.parentName ? `Subitem of: ${input.parentName}` : null];
  const out = [`# ${item.name}`, "", place.filter(Boolean).join(" · "), `Link: ${input.origin}/boards/${item.boardId}?item=${item.id}`];

  const fields = fieldTexts(input.columns, item.values, shape);
  if (fields.length) {
    out.push("", "## Fields");
    for (const f of fields) {
      const lines = f.text.split("\n");
      if (lines.length === 1) out.push(`- ${f.title}: ${f.text}`);
      else out.push(`- ${f.title}:`, ...lines.map((l) => `  ${l}`));
    }
  }

  if (input.subitems.length) {
    out.push("", `## Subitems (${input.subitems.length})`);
    for (const s of input.subitems) {
      const rest = fieldTexts(input.subitemColumns, s.values, shape).map((f) => `${f.title}: ${f.text.replace(/\s*\n\s*/g, " ")}`).join(", ");
      out.push(`- [${s.done ? "x" : " "}] ${s.name}${rest ? ` — ${rest}` : ""}`);
    }
  }

  if (input.comments.length) {
    out.push("", `## Updates (${input.comments.length})`);
    for (const c of input.comments) {
      const author = input.members.find((m) => m.userId === c.authorId);
      out.push("", `### ${author ? nameOf(author) : c.authorId ? "Former member" : "Deleted user"} · ${utc(c.createdAt)}`);
      if (c.body.trim()) out.push(c.body.trim());
      if (c.files.length) out.push(`Files: ${c.files.map((f) => f.name).join(", ")}`);
    }
  }
  return `${out.join("\n")}\n`;
}
