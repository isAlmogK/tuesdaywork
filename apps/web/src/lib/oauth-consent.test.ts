import { expect, test } from "vitest";
import { describeScopes, oauthQuery, postOAuthStep } from "./oauth-consent";

test("scopes are described in plain language, once each", () => {
  expect(describeScopes("openid profile offline_access openid")).toEqual([
    "Confirm who you are",
    "See your name and picture",
    "Stay connected until you disconnect it",
  ]);
  expect(describeScopes("boards:write")).toEqual(['Use the "boards:write" permission']);
  expect(describeScopes(undefined)).toEqual([]);
});

test("the OAuth query is passed back exactly as received", () => {
  expect(oauthQuery("?client_id=a%20b&sig=x")).toBe("client_id=a%20b&sig=x");
  expect(oauthQuery("client_id=a")).toBe("client_id=a");
});

test("postOAuthStep posts JSON with the session cookie and returns the next URL", async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const fakeFetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return Response.json({ redirect: true, url: "http://127.0.0.1:9/cb?code=abc" });
  }) as typeof fetch;
  const result = await postOAuthStep("/api/auth/oauth2/consent", { accept: true, oauth_query: "q=1" }, fakeFetch);
  expect(result).toEqual({ ok: true, url: "http://127.0.0.1:9/cb?code=abc" });
  expect(calls[0]).toMatchObject({ url: "/api/auth/oauth2/consent", init: { method: "POST", credentials: "same-origin", body: '{"accept":true,"oauth_query":"q=1"}' } });
});

test("postOAuthStep turns Better Auth errors into a message", async () => {
  const refused = (async () => Response.json({ message: "Missing or null Origin" }, { status: 403 })) as typeof fetch;
  expect(await postOAuthStep("/api/auth/oauth2/continue", {}, refused)).toEqual({ ok: false, message: "Missing or null Origin" });
  const broken = (async () => new Response("oops", { status: 500 })) as typeof fetch;
  expect(await postOAuthStep("/api/auth/oauth2/continue", {}, broken)).toEqual({ ok: false, message: "Something went wrong. Try again." });
});
