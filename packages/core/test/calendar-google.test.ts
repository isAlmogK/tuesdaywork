import { expect, test } from "vitest";
import { authUrl, createGoogleApi } from "../src/calendar/google.ts";
import { GoogleCalendarGone, GoogleRefused, GoogleRejected } from "../src/calendar/types.ts";

type Call = { url: string; init: RequestInit };
function fake(responses: { status?: number; body?: unknown }[]) {
  const calls: Call[] = [];
  const f = (async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    const r = responses.shift() ?? { status: 200, body: {} };
    const status = r.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(r.body ?? {}), { status });
  }) as typeof fetch;
  return { calls, api: createGoogleApi({ clientId: "cid", clientSecret: "sec", fetch: f }) };
}
const jwt = (payload: object) => `h.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.s`;

test("exchangeCode posts the form and reads expiry, scopes and the email", async () => {
  const { calls, api } = fake([{ body: { access_token: "AT", refresh_token: "RT", expires_in: 3600, scope: "openid email", id_token: jwt({ email: "a@b.co" }) } }]);
  const before = Date.now();
  const t = await api.exchangeCode({ code: "c", codeVerifier: "v", redirectUri: "https://t/cb" });
  expect(calls[0]!.url).toBe("https://oauth2.googleapis.com/token");
  const form = new URLSearchParams(String(calls[0]!.init.body));
  expect(Object.fromEntries(form)).toEqual({ code: "c", client_id: "cid", client_secret: "sec", redirect_uri: "https://t/cb", grant_type: "authorization_code", code_verifier: "v" });
  expect(t).toMatchObject({ accessToken: "AT", refreshToken: "RT", scopes: ["openid", "email"], email: "a@b.co" });
  expect(t.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 3_600_000);
});

test("refresh with invalid_grant throws GoogleRefused", async () => {
  const { api } = fake([{ status: 400, body: { error: "invalid_grant" } }]);
  await expect(api.refresh("RT")).rejects.toBeInstanceOf(GoogleRefused);
});

test("listEvents queries the calendar and maps all-day, cancelled and declined", async () => {
  const { calls, api } = fake([{ body: { items: [
    { id: "1", summary: "A", htmlLink: "https://g/1", start: { date: "2026-12-03" }, end: { date: "2026-12-04" } },
    { id: "2", status: "cancelled", start: { dateTime: "2026-12-03T10:00:00Z" }, end: { dateTime: "2026-12-03T11:00:00Z" } },
    { id: "3", start: { dateTime: "2026-12-03T10:00:00Z" }, end: { dateTime: "2026-12-03T11:00:00Z" }, attendees: [{ self: true, responseStatus: "declined" }] },
    { id: "4", start: { date: "2026-12-04" }, end: { date: "2026-12-05" }, extendedProperties: { private: { tuesdaySyncId: "s1", tuesdayItemId: "i1" } } },
  ] } }]);
  const evs = await api.listEvents("AT", "me@x.co", "2026-12-01T00:00:00Z", "2026-12-15T00:00:00Z");
  const u = new URL(calls[0]!.url);
  expect(u.origin + u.pathname).toBe("https://www.googleapis.com/calendar/v3/calendars/me%40x.co/events");
  expect(Object.fromEntries(u.searchParams)).toEqual({ timeMin: "2026-12-01T00:00:00Z", timeMax: "2026-12-15T00:00:00Z", singleEvents: "true", orderBy: "startTime", maxResults: "250" });
  expect(evs[0]).toMatchObject({ id: "1", allDay: true, cancelled: false, declined: false, start: "2026-12-03" });
  expect(evs[1]!.cancelled).toBe(true);
  expect(evs[2]!.declined).toBe(true);
  expect(evs.map((e) => e.fromTuesday)).toEqual([false, false, false, true]);
});

const body = { summary: "S" } as never;

test("putEvent PUTs, and on 404 POSTs the body with the id", async () => {
  const { calls, api } = fake([{ status: 404 }, { status: 200 }]);
  await api.putEvent("AT", "cal", "evt1", body);
  expect(calls[0]!.init.method).toBe("PUT");
  expect(calls[0]!.url).toBe("https://www.googleapis.com/calendar/v3/calendars/cal/events/evt1");
  expect(calls[1]!.init.method).toBe("POST");
  expect(calls[1]!.url).toBe("https://www.googleapis.com/calendar/v3/calendars/cal/events");
  expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ summary: "S", id: "evt1" });
});

test("deleteEvent treats 404 and 410 as success", async () => {
  const { api } = fake([{ status: 404 }, { status: 410 }]);
  await expect(api.deleteEvent("AT", "cal", "e")).resolves.toBeUndefined();
  await expect(api.deleteEvent("AT", "cal", "e")).resolves.toBeUndefined();
});

test("a 401 throws GoogleRefused; a 500 throws a plain error without the token", async () => {
  const a = fake([{ status: 401 }]);
  await expect(a.api.listCalendars("SECRET-TOKEN")).rejects.toBeInstanceOf(GoogleRefused);
  const b = fake([{ status: 500 }]);
  const err = await b.api.listCalendars("SECRET-TOKEN").catch((e: Error) => e);
  expect(err).toBeInstanceOf(Error);
  expect(err).not.toBeInstanceOf(GoogleRefused);
  expect((err as Error).message).toContain("500");
  expect((err as Error).message).not.toContain("SECRET-TOKEN");
});

test("authUrl asks for offline access with PKCE and the scopes joined by spaces", () => {
  const u = new URL(authUrl({ clientId: "cid", redirectUri: "https://t/cb", scopes: ["a", "b"], state: "st", codeChallenge: "ch", loginHint: "x@y.co" }));
  const p = u.searchParams;
  expect(p.get("access_type")).toBe("offline");
  expect(p.get("prompt")).toBe("consent");
  expect(p.get("include_granted_scopes")).toBe("true");
  expect(p.get("code_challenge_method")).toBe("S256");
  expect(p.get("scope")).toBe("a b");
  expect(p.get("login_hint")).toBe("x@y.co");
});

const gErr = (reason: string, status?: string) => ({ error: { code: 403, status, errors: [{ reason, message: "m" }] } });

test("a 403 for rate limits stays a plain, retryable error; any other 403 is GoogleRefused without the token", async () => {
  for (const reason of ["rateLimitExceeded", "userRateLimitExceeded"]) {
    const { api } = fake([{ status: 403, body: gErr(reason) }]);
    const err = await api.listCalendars("SECRET-TOKEN").catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(GoogleRefused);
  }
  const byStatus = fake([{ status: 403, body: { error: { code: 403, status: "rateLimitExceeded" } } }]);
  expect(await byStatus.api.listCalendars("AT").catch((e: Error) => e)).not.toBeInstanceOf(GoogleRefused);
  for (const body of [gErr("insufficientPermissions", "PERMISSION_DENIED"), gErr("forbidden"), "not json"]) {
    const { api } = fake([{ status: 403, body }]);
    const err = await api.putEvent("SECRET-TOKEN", "cal", "e", { summary: "S" } as never).catch((e: Error) => e);
    expect(err).toBeInstanceOf(GoogleRefused);
    expect((err as Error).message).not.toContain("SECRET-TOKEN");
  }
  const access = fake([{ status: 403, body: gErr("requiredAccessLevel") }]);
  expect(await access.api.putEvent("AT", "cal", "e", { summary: "S" } as never).catch((e: GoogleRefused) => e.reason)).toBe("requiredAccessLevel");
});

test("a 400 on an event call is GoogleRejected; a 404 inserting is GoogleCalendarGone", async () => {
  const a = fake([{ status: 400 }]);
  const rejected = await a.api.putEvent("SECRET-TOKEN", "cal", "e", { summary: "S" } as never).catch((e: Error) => e);
  expect(rejected).toBeInstanceOf(GoogleRejected);
  expect((rejected as Error).message).not.toContain("SECRET-TOKEN");
  const b = fake([{ status: 404 }, { status: 400 }]);
  expect(await b.api.putEvent("AT", "cal", "e", { summary: "S" } as never).catch((e: Error) => e)).toBeInstanceOf(GoogleRejected);
  const c = fake([{ status: 404 }, { status: 404 }]);
  expect(await c.api.putEvent("AT", "cal", "e", { summary: "S" } as never).catch((e: Error) => e)).toBeInstanceOf(GoogleCalendarGone);
  const d = fake([{ status: 400 }]);
  const notEvent = await d.api.listCalendars("AT").catch((e: Error) => e);
  expect(notEvent).not.toBeInstanceOf(GoogleRejected);
});
