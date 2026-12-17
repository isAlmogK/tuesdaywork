import type { ActionOutput } from "@tuesday/core";

export type ConnectedApp = ActionOutput<"connections.list">["apps"][number];
export type Token = ActionOutput<"tokens.list">["tokens"][number];

interface RowBase { key: string; name: string; userId: string; connectedAt: string; lastUsedAt: string | null }
export type ConnectionRow =
  | (RowBase & { kind: "app"; clientId: string })
  | (RowBase & { kind: "token"; tokenId: string; prefix: string; revokedAt: string | null });

/** An app's registered name; for a Client ID Metadata Document client, its host; else "Unnamed app". */
export function appName(app: { name: string | null; clientId: string }): string {
  const name = app.name?.trim();
  if (name) return name;
  try {
    const url = new URL(app.clientId);
    if (url.protocol === "https:") return url.hostname;
  } catch {
    // not a URL
  }
  return "Unnamed app";
}

/** OAuth apps and personal tokens in one list, newest first. */
export function connectionRows(apps: ConnectedApp[], tokens: Token[]): ConnectionRow[] {
  const rows: ConnectionRow[] = [
    ...apps.map((a): ConnectionRow => ({
      kind: "app", key: `app:${a.userId}:${a.clientId}`, name: appName(a), userId: a.userId,
      connectedAt: a.connectedAt, lastUsedAt: a.lastUsedAt, clientId: a.clientId,
    })),
    ...tokens.map((t): ConnectionRow => ({
      kind: "token", key: `token:${t.id}`, name: t.name, userId: t.userId, connectedAt: t.createdAt,
      lastUsedAt: t.lastUsedAt, tokenId: t.id, prefix: t.prefix, revokedAt: t.revokedAt,
    })),
  ];
  return rows.sort((a, b) => b.connectedAt.localeCompare(a.connectedAt));
}

/** Dates as YYYY-MM-DD so the server render and the browser render match (no locale differences). */
export const day = (iso: string) => iso.slice(0, 10);

export function tokenStatus(token: { revokedAt: string | null; lastUsedAt: string | null }): string {
  if (token.revokedAt) return `Revoked ${day(token.revokedAt)}`;
  return token.lastUsedAt ? `Last used ${day(token.lastUsedAt)}` : "Never used";
}

export function lastUsedLabel(row: ConnectionRow): string {
  return tokenStatus({ revokedAt: row.kind === "token" ? row.revokedAt : null, lastUsedAt: row.lastUsedAt });
}

/** The newest use after openedAt (both ISO strings from the server), or null while nothing has called yet. */
export function firstCallSince(openedAt: string, rows: ConnectionRow[]): (ConnectionRow & { lastUsedAt: string }) | null {
  let best: (ConnectionRow & { lastUsedAt: string }) | null = null;
  for (const row of rows) {
    if (row.lastUsedAt && row.lastUsedAt > openedAt && (!best || row.lastUsedAt > best.lastUsedAt)) {
      best = row as ConnectionRow & { lastUsedAt: string };
    }
  }
  return best;
}
