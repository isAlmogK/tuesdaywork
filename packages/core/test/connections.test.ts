import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { bearerAccess, bearerIdentity } from "../src/auth/bearer.ts";
import { oauthConsent, oauthRefreshToken } from "../src/db/schema/auth.ts";
import type { Via } from "../src/runtime/types.ts";
import { addMember, asTestAccount, createTestAccount, db } from "./helpers.ts";
import { auth, bearer, connectApp, refresh } from "./oauth-helpers.ts";

// connections.* run only from the web UI, so every call here is via "ui" unless it says otherwise.
async function ownerWithApp(clientName = "Claude") {
  const app = await connectApp({ clientName });
  return { app, owner: asTestAccount(app.accountId, app.userId, "owner", "ui") };
}

test("list shows the caller's connected app with its name; last used is set by the first call", async () => {
  const { app, owner } = await ownerWithApp("Claude Code");
  const before = await owner.call("connections.list", {});
  expect(before.apps).toEqual([
    { clientId: app.clientId, name: "Claude Code", icon: null, userId: app.userId, connectedAt: expect.any(String), lastUsedAt: null },
  ]);
  await bearerIdentity(auth, db, bearer(app.accessToken));
  const after = await owner.call("connections.list", {});
  expect(after.apps[0]!.lastUsedAt).toEqual(expect.any(String));
});

test("members see only their own apps; all needs admin and shows everyone's", async () => {
  const { app, owner } = await ownerWithApp("Owner's app");
  const teammate = await addMember(app.accountId, "member");
  await connectApp({ email: `${teammate.userId}@test.local`, accountId: app.accountId, clientName: "Teammate's app" });
  const member = teammate.via("ui");
  expect((await member.call("connections.list", {})).apps.map((a) => a.name)).toEqual(["Teammate's app"]);
  await expect(member.call("connections.list", { all: true })).rejects.toMatchObject({ code: "forbidden" });
  expect((await owner.call("connections.list", { all: true })).apps.map((a) => a.name).sort()).toEqual(["Owner's app", "Teammate's app"]);
});

test("disconnect removes the consent, revokes refresh tokens and stops the access token at once", async () => {
  const { app, owner } = await ownerWithApp();
  expect(await owner.call("connections.disconnect", { clientId: app.clientId })).toEqual({ clientId: app.clientId, userId: app.userId });
  expect((await owner.call("connections.list", {})).apps).toEqual([]);
  expect(await bearerIdentity(auth, db, bearer(app.accessToken))).toBeNull();
  const consents = await db.select().from(oauthConsent).where(and(eq(oauthConsent.clientId, app.clientId), eq(oauthConsent.userId, app.userId)));
  expect(consents).toEqual([]);
  const refreshTokens = await db.select({ revoked: oauthRefreshToken.revoked }).from(oauthRefreshToken).where(eq(oauthRefreshToken.clientId, app.clientId));
  expect(refreshTokens.every((r) => r.revoked !== null)).toBe(true);
  if (app.refreshToken) expect(await refresh(app.clientId, app.refreshToken)).not.toBe(200);
});

test("members can't disconnect a teammate's app; admins can", async () => {
  const { app, owner } = await ownerWithApp();
  const teammate = await addMember(app.accountId, "member");
  const theirs = await connectApp({ email: `${teammate.userId}@test.local`, accountId: app.accountId });
  const member = teammate.via("ui");
  await expect(member.call("connections.disconnect", { clientId: app.clientId, userId: app.userId })).rejects.toMatchObject({ code: "not_found" });
  expect(await owner.call("connections.disconnect", { clientId: theirs.clientId, userId: teammate.userId }))
    .toEqual({ clientId: theirs.clientId, userId: teammate.userId });
});

test("disconnecting twice, or another account's app, is not found", async () => {
  const { app, owner } = await ownerWithApp();
  const other = (await createTestAccount()).via("ui");
  const gone = { code: "not_found", message: "This app is no longer connected." };
  await expect(other.call("connections.disconnect", { clientId: app.clientId, userId: app.userId })).rejects.toMatchObject({ code: "not_found" });
  await owner.call("connections.disconnect", { clientId: app.clientId });
  await expect(owner.call("connections.disconnect", { clientId: app.clientId })).rejects.toMatchObject(gone);
  expect((await other.call("connections.list", { all: true })).apps).toEqual([]);
});

test("agent surfaces can't list or disconnect apps", async () => {
  const { app, owner } = await ownerWithApp();
  const refused = { code: "forbidden", message: "Manage connected apps in Tuesday's Settings → Connected apps." };
  const others: Via[] = ["api", "mcp", "cli", "ai_chat", "automation"];
  for (const via of others) {
    await expect(owner.via(via).call("connections.list", {}), via).rejects.toMatchObject(refused);
    await expect(owner.via(via).call("connections.disconnect", { clientId: app.clientId }), via).rejects.toMatchObject(refused);
  }
  expect((await owner.call("connections.list", {})).apps).toHaveLength(1);
});

async function twoTeamApp() {
  const app = await connectApp({ clientName: "Claude", extraTeams: 1 });
  const home = asTestAccount(app.accountId, app.userId, "owner", "ui");
  const other = asTestAccount(app.otherAccountIds[0]!, app.userId, "owner", "ui");
  const revoked = async () =>
    (await db.select({ revoked: oauthRefreshToken.revoked }).from(oauthRefreshToken).where(eq(oauthRefreshToken.clientId, app.clientId)))
      .map((r) => r.revoked !== null);
  return { app, home, other, revoked };
}

test("each team lists a two-team app and disconnects it for itself; the last team ends the grant", async () => {
  const { app, home, other, revoked } = await twoTeamApp();
  expect((await other.call("connections.list", {})).apps.map((a) => a.name)).toEqual(["Claude"]);
  await other.call("connections.disconnect", { clientId: app.clientId });
  expect((await other.call("connections.list", {})).apps).toEqual([]);
  expect((await bearerAccess(auth, db, bearer(app.accessToken)))?.teams.map((t) => t.accountId)).toEqual([app.accountId]);
  expect(await revoked()).not.toContain(true);
  await home.call("connections.disconnect", { clientId: app.clientId });
  expect(await bearerAccess(auth, db, bearer(app.accessToken))).toBeNull();
  expect(await revoked()).not.toContain(false);
});

test("disconnecting the home team first keeps the tokens for the other team, until that one goes too", async () => {
  const { app, home, other, revoked } = await twoTeamApp();
  await home.call("connections.disconnect", { clientId: app.clientId });
  expect((await bearerAccess(auth, db, bearer(app.accessToken)))?.teams.map((t) => t.accountId)).toEqual(app.otherAccountIds);
  expect(await revoked()).not.toContain(true);
  await other.call("connections.disconnect", { clientId: app.clientId });
  expect(await revoked()).not.toContain(false);
});
