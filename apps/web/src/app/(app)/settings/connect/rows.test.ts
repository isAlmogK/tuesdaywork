import { expect, test } from "vitest";
import { appName, connectionRows, firstCallSince, lastUsedLabel, tokenStatus } from "./rows";

const app = (over: Partial<Parameters<typeof connectionRows>[0][number]> = {}) => ({
  clientId: "c1", name: "Claude", icon: null, userId: "u1", connectedAt: "2026-11-14T10:00:00.000Z", lastUsedAt: null, ...over,
});
const token = (over: Partial<Parameters<typeof connectionRows>[1][number]> = {}) => ({
  id: "t1", userId: "u1", name: "laptop", prefix: "tue_abcdefgh", lastUsedAt: null, revokedAt: null, createdAt: "2026-11-15T09:00:00.000Z", ...over,
});

test("apps and tokens merge into one list, newest first", () => {
  const rows = connectionRows([app()], [token()]);
  expect(rows.map((r) => [r.kind, r.name])).toEqual([["token", "laptop"], ["app", "Claude"]]);
  expect(rows.map((r) => r.key)).toEqual(["token:t1", "app:u1:c1"]);
});

test("an app without a name shows its metadata host, else Unnamed app", () => {
  expect(appName({ name: "  Cursor ", clientId: "x" })).toBe("Cursor");
  expect(appName({ name: null, clientId: "https://claude.ai/oauth/client.json" })).toBe("claude.ai");
  expect(appName({ name: "", clientId: "abc123" })).toBe("Unnamed app");
});

test("last used says revoked, used or never used", () => {
  expect(tokenStatus({ revokedAt: "2026-11-14T10:00:00.000Z", lastUsedAt: "2026-11-13T10:00:00.000Z" })).toBe("Revoked 2026-11-14");
  expect(tokenStatus({ revokedAt: null, lastUsedAt: "2026-11-13T10:00:00.000Z" })).toBe("Last used 2026-11-13");
  const [row] = connectionRows([app({ lastUsedAt: "2026-11-15T08:00:00.000Z" })], []);
  expect(lastUsedLabel(row!)).toBe("Last used 2026-11-15");
  expect(lastUsedLabel(connectionRows([app()], [])[0]!)).toBe("Never used");
});

test("the check finds the newest use after the guide opened", () => {
  const opened = "2026-11-15T10:00:00.000Z";
  const rows = connectionRows(
    [app({ lastUsedAt: "2026-11-15T09:59:59.000Z" }), app({ clientId: "c2", name: "Cursor", lastUsedAt: "2026-11-15T10:00:05.000Z" })],
    [token({ lastUsedAt: "2026-11-15T10:00:02.000Z" })],
  );
  expect(firstCallSince(opened, rows)?.name).toBe("Cursor");
  expect(firstCallSince("2026-11-15T11:00:00.000Z", rows)).toBeNull();
});
