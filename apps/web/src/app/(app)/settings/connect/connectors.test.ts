import { expect, test } from "vitest";
import { CONNECTORS, connectorHref, connectorOf, connectorStatus, parseConnector } from "./connectors";
import type { ConnectionRow } from "./rows";

const app = (name: string, over: Partial<ConnectionRow> = {}): ConnectionRow => ({
  kind: "app", key: `app:u1:${name}`, name, userId: "u1", connectedAt: "2026-11-20T10:00:00.000Z", lastUsedAt: null, clientId: name,
  ...over,
} as ConnectionRow);
const token = (over: Partial<Extract<ConnectionRow, { kind: "token" }>> = {}): ConnectionRow => ({
  kind: "token", key: "token:t1", name: "laptop", userId: "u1", connectedAt: "2026-11-21T10:00:00.000Z", lastUsedAt: null,
  tokenId: "t1", prefix: "tue_abc", revokedAt: null, ...over,
});

test("seven cards, in order, each with a hint", () => {
  expect(CONNECTORS.map((c) => c.id)).toEqual(["claude", "claude-code", "cursor", "vscode", "codex", "other", "token"]);
  for (const c of CONNECTORS) expect(c.hint.length).toBeGreaterThan(0);
});

test("parseConnector accepts the card ids and nothing else", () => {
  for (const c of CONNECTORS) expect(parseConnector(c.id)).toBe(c.id);
  expect(parseConnector("chatgpt")).toBeNull();
  expect(parseConnector(undefined)).toBeNull();
  expect(parseConnector(["claude"])).toBeNull();
});

test("connectorHref keeps the admin's All members switch", () => {
  expect(connectorHref("claude-code", false)).toBe("/settings/connect?app=claude-code");
  expect(connectorHref("cursor", true)).toBe("/settings/connect?app=cursor&all=1");
  expect(connectorHref(null, true)).toBe("/settings/connect?all=1");
  expect(connectorHref(null, false)).toBe("/settings/connect");
});

test("an OAuth app belongs to a card by its registered name", () => {
  expect(connectorOf(app("Claude"))).toBe("claude");
  expect(connectorOf(app("claude.ai"))).toBe("claude");
  expect(connectorOf(app("Claude Code (tuesday)"))).toBe("claude-code");
  expect(connectorOf(app("Cursor"))).toBe("cursor");
  expect(connectorOf(app("Visual Studio Code"))).toBe("vscode");
  expect(connectorOf(app("VS Code Insiders"))).toBe("vscode");
  expect(connectorOf(app("Codex"))).toBe("codex");
  expect(connectorOf(app("codex-mcp-client"))).toBe("codex");
  expect(connectorOf(app("Zed"))).toBeNull();
  expect(connectorOf(app("Unnamed app"))).toBeNull();
});

test("a personal token belongs to the token card", () => {
  expect(connectorOf(token())).toBe("token");
});

test("a card's status is the newest matching connection of this person, not a revoked token", () => {
  const rows = [
    app("Cursor", { lastUsedAt: "2026-11-25T08:00:00.000Z" }),
    app("Cursor", { key: "app:u1:c2", lastUsedAt: "2026-11-26T08:00:00.000Z" }),
    app("Cursor", { key: "app:u2:c3", userId: "u2", lastUsedAt: "2026-11-27T08:00:00.000Z" }),
    token({ revokedAt: "2026-11-22T00:00:00.000Z", lastUsedAt: "2026-11-21T12:00:00.000Z" }),
  ];
  expect(connectorStatus(rows, "cursor", "u1")).toEqual({ lastUsedAt: "2026-11-26T08:00:00.000Z" });
  expect(connectorStatus(rows, "token", "u1")).toBeNull();
  expect(connectorStatus(rows, "claude", "u1")).toBeNull();
  expect(connectorStatus([app("Claude")], "claude", "u1")).toEqual({ lastUsedAt: null });
  expect(connectorStatus(rows, "other", "u1")).toBeNull();
});
