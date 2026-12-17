import { and, eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { bearerAccess, bearerIdentity } from "../src/auth/bearer.ts";
import { member, oauthConsent, organization } from "../src/db/schema/auth.ts";
import { createTestAccount, db, insertAccount } from "./helpers.ts";
import { syncGrantTeams } from "../src/auth/grant-teams.ts";
import { auth, authorize, bearer, connectApp, consentAndExchange, grantTeam, registerClient, signIn } from "./oauth-helpers.ts";

const nameOf = async (id: string) => (await db.select({ name: organization.name }).from(organization).where(eq(organization.id, id)))[0]!.name;

test("an OAuth token reaches every team with a consent where the user is still a member, home team first", async () => {
  const app = await connectApp();
  const other = await insertAccount(app.userId);
  await grantTeam(app, other);
  expect(await bearerAccess(auth, db, bearer(app.accessToken))).toEqual({
    userId: app.userId,
    clientId: app.clientId,
    teams: [
      { userId: app.userId, accountId: app.accountId, role: "admin", name: await nameOf(app.accountId) },
      { userId: app.userId, accountId: other, role: "admin", name: await nameOf(other) },
    ],
  });
  // REST and file downloads keep one team: the first.
  expect(await bearerIdentity(auth, db, bearer(app.accessToken))).toEqual({ userId: app.userId, accountId: app.accountId, role: "admin" });
});

test("a team the user left drops out; the home team can go while another stays", async () => {
  const app = await connectApp();
  const other = await insertAccount(app.userId);
  await grantTeam(app, other);
  await db.delete(member).where(and(eq(member.organizationId, app.accountId), eq(member.userId, app.userId)));
  expect((await bearerAccess(auth, db, bearer(app.accessToken)))?.teams.map((t) => t.accountId)).toEqual([other]);
  await db.delete(member).where(and(eq(member.organizationId, other), eq(member.userId, app.userId)));
  expect(await bearerAccess(auth, db, bearer(app.accessToken))).toBeNull();
});

test("a team without a consent row doesn't count, even if the user is a member", async () => {
  const app = await connectApp();
  await insertAccount(app.userId);
  expect((await bearerAccess(auth, db, bearer(app.accessToken)))?.teams.map((t) => t.accountId)).toEqual([app.accountId]);
});

test("another person's consent rows never count (cross-account)", async () => {
  const app = await connectApp();
  const stranger = await createTestAccount();
  // A consent row for a team the user isn't in: membership is required too.
  await grantTeam(app, stranger.accountId);
  expect((await bearerAccess(auth, db, bearer(app.accessToken)))?.teams.map((t) => t.accountId)).toEqual([app.accountId]);
});

test("a personal token reaches its one team and has no client", async () => {
  const a = (await createTestAccount()).via("ui");
  const { token } = await a.call("tokens.create", { name: "cli" });
  expect(await bearerAccess(auth, db, bearer(token))).toEqual({
    userId: a.userId, clientId: null, teams: [{ userId: a.userId, accountId: a.accountId, role: "admin", name: await nameOf(a.accountId) }],
  });
  expect(await bearerAccess(auth, db, new Headers())).toBeNull();
});

test("consent rows for every team are gone: the token reaches nothing", async () => {
  const app = await connectApp();
  await db.delete(oauthConsent).where(and(eq(oauthConsent.clientId, app.clientId), eq(oauthConsent.userId, app.userId)));
  expect(await bearerAccess(auth, db, bearer(app.accessToken))).toBeNull();
});

const consentTeams = async (clientId: string, userId: string) =>
  (await db.select({ ref: oauthConsent.referenceId }).from(oauthConsent)
    .where(and(eq(oauthConsent.clientId, clientId), eq(oauthConsent.userId, userId)))).map((r) => r.ref).sort();

test("Approve grants every team the user is in, with the home team's scopes", async () => {
  const app = await connectApp({ extraTeams: 2 });
  expect(await consentTeams(app.clientId, app.userId)).toEqual([app.accountId, ...app.otherAccountIds].sort());
  expect((await bearerAccess(auth, db, bearer(app.accessToken)))?.teams.map((t) => t.accountId))
    .toEqual([app.accountId, ...app.otherAccountIds]);
  const rows = await db.select({ scopes: oauthConsent.scopes }).from(oauthConsent).where(eq(oauthConsent.clientId, app.clientId));
  expect(new Set(rows.map((r) => r.scopes.join(" "))).size).toBe(1);
});

test("syncing again drops teams the user left and adds teams they joined", async () => {
  const app = await connectApp({ extraTeams: 1 });
  const [left] = app.otherAccountIds;
  await db.delete(member).where(and(eq(member.organizationId, left!), eq(member.userId, app.userId)));
  const joined = await insertAccount(app.userId);
  await syncGrantTeams(db, { clientId: app.clientId, userId: app.userId, home: app.accountId });
  expect(await consentTeams(app.clientId, app.userId)).toEqual([app.accountId, joined].sort());
});

test("without an active team, the first team is home and the consent page comes straight away", async () => {
  const cookie = await signIn();
  const userId = (await auth.api.getSession({ headers: new Headers({ cookie }) }))!.user.id;
  const team = await insertAccount(userId);
  const clientId = await registerClient();
  const { verifier, next } = await authorize(cookie, clientId);
  expect(next.pathname).toBe("/oauth/consent");
  const { accessToken } = await consentAndExchange(cookie, clientId, verifier, next);
  expect(await bearerIdentity(auth, db, bearer(accessToken))).toEqual({ userId, accountId: team, role: "admin" });
});
