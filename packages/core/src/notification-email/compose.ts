import { escapeHtml } from "../mail/markdown.ts";
import type { EmailKind } from "./kinds.ts";

/** One Inbox row as the email shows it. summary is the Inbox's (the 140-character snippet, "attached N files", or the item name). */
export interface EmailEntry { kind: EmailKind; actorName: string | null; itemId: string; itemName: string; boardId: string; boardName: string; summary: string }

const did = (e: EmailEntry) => {
  const who = e.actorName?.trim() || "Someone";
  if (e.kind === "mention") return `${who} mentioned you on ${e.itemName}`;
  if (e.kind === "assigned") return `${who} assigned you ${e.itemName}`;
  return `${who} commented on ${e.itemName}`;
};

/** The subject, text, simple escaped HTML and List-Unsubscribe headers of one notification email (entries oldest first). */
export function composeNotificationEmail(input: { entries: EmailEntry[]; teamName: string; appUrl: string; token: string }) {
  const base = input.appUrl.replace(/\/+$/, "");
  const t = encodeURIComponent(input.token);
  const unsubscribe = `${base}/unsubscribe?t=${t}`;
  const oneClick = `${base}/api/unsubscribe?t=${t}`;
  const preferences = `${base}/settings/preferences`;
  const link = (e: EmailEntry) => `${base}/boards/${e.boardId}?item=${e.itemId}`;
  const snippet = (e: EmailEntry) => (e.kind === "assigned" ? null : `"${e.summary}"`);
  const subject = (input.entries.length === 1 ? did(input.entries[0]!) : `${input.entries.length} new notifications in ${input.teamName}`)
    .replace(/\s+/g, " ").trim().slice(0, 250);
  const footer = `You're getting this because of your email settings in ${input.teamName}.`;
  const text = [
    ...input.entries.map((e) => [`${did(e)} · ${e.boardName}`, snippet(e), `Open in Tuesday: ${link(e)}`].filter(Boolean).join("\n")),
    [footer, `Turn off emails like this: ${unsubscribe}`, `Email preferences: ${preferences}`].join("\n"),
  ].join("\n\n");
  const a = (href: string, label: string) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  const html = [
    ...input.entries.map((e) => {
      const s = snippet(e);
      return `<p>${escapeHtml(did(e))} · ${escapeHtml(e.boardName)}${s ? `<br>${escapeHtml(s)}` : ""}<br>${a(link(e), "Open in Tuesday")}</p>`;
    }),
    `<p>${escapeHtml(footer)}<br>${a(unsubscribe, "Turn off emails like this")} · ${a(preferences, "Email preferences")}</p>`,
  ].join("\n");
  return { subject, text, html, headers: { "List-Unsubscribe": `<${oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } };
}
