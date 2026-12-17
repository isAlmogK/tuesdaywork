import type { ConnectionRow } from "./rows";

/** One card per client. The open card lives in the URL (?app=) so a link can open its guide. */
export type ConnectorId = "claude" | "claude-code" | "cursor" | "vscode" | "codex" | "other" | "token";

export interface Connector { id: ConnectorId; label: string; hint: string }

export const CONNECTORS: readonly Connector[] = [
  { id: "claude", label: "Claude", hint: "Web, Desktop and mobile" },
  { id: "claude-code", label: "Claude Code", hint: "In your terminal" },
  { id: "cursor", label: "Cursor", hint: "Code editor" },
  { id: "vscode", label: "VS Code", hint: "Code editor with Copilot" },
  { id: "codex", label: "Codex", hint: "OpenAI's coding agent" },
  { id: "other", label: "Other MCP app", hint: "Any app that speaks MCP" },
  { id: "token", label: "Personal token", hint: "For the tuesday CLI, scripts and apps that only take a header" },
];

export function connectorLabel(id: ConnectorId): string {
  return CONNECTORS.find((c) => c.id === id)!.label;
}

export function parseConnector(value: unknown): ConnectorId | null {
  return typeof value === "string" && CONNECTORS.some((c) => c.id === value) ? (value as ConnectorId) : null;
}

export function connectorHref(id: ConnectorId | null, all: boolean): string {
  const query = new URLSearchParams();
  if (id) query.set("app", id);
  if (all) query.set("all", "1");
  const qs = query.toString();
  return qs ? `/settings/connect?${qs}` : "/settings/connect";
}

// The names clients register with (OAuth dynamic registration or a metadata document), checked in this order:
// "Claude Code (tuesday)" must not read as Claude.
const NAME_PATTERNS: [RegExp, ConnectorId][] = [
  [/^claude code\b/i, "claude-code"],
  [/^claude\b|^claude\.ai$/i, "claude"],
  [/\bcursor\b/i, "cursor"],
  [/visual studio code|\bvs ?code\b/i, "vscode"],
  [/\bcodex\b/i, "codex"],
];

/** Which card a connection belongs to, or null for a client Tuesday doesn't know by name. */
export function connectorOf(row: ConnectionRow): ConnectorId | null {
  if (row.kind === "token") return "token";
  return NAME_PATTERNS.find(([pattern]) => pattern.test(row.name))?.[1] ?? null;
}

/** The newest live connection of this person for a card, or null when there is none. */
export function connectorStatus(rows: ConnectionRow[], id: ConnectorId, userId: string): { lastUsedAt: string | null } | null {
  let best: ConnectionRow | null = null;
  for (const row of rows) {
    if (row.userId !== userId || connectorOf(row) !== id) continue;
    if (row.kind === "token" && row.revokedAt) continue;
    if (!best || (row.lastUsedAt ?? "") > (best.lastUsedAt ?? "")) best = row;
  }
  return best ? { lastUsedAt: best.lastUsedAt } : null;
}
