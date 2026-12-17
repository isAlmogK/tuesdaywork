import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { isPublicPath, proxy } from "./proxy";

// Tuesday Cloud shows the marketing site; the self-hosting tests turn this off.
beforeEach(() => { vi.stubEnv("TUESDAY_PLANS", "cloud"); vi.stubEnv("TUESDAY_SITE", ""); });
afterEach(() => { vi.unstubAllEnvs(); });

test("signed-out requests go to sign-in with the page they wanted", () => {
  const res = proxy(new NextRequest("http://localhost:3000/boards/abc?view=kanban"));
  expect(res.status).toBe(307);
  expect(res.headers.get("location")).toBe("http://localhost:3000/sign-in?next=%2Fboards%2Fabc%3Fview%3Dkanban");
});

test("the landing page, legal pages, comparison pages and SEO files are public", () => {
  for (const path of ["/", "/privacy", "/terms", "/dpa", "/vs/monday", "/vs/asana", "/vs/clickup", "/robots.txt", "/sitemap.xml", "/opengraph-image", "/opengraph-image-1a2b3c", "/twitter-image", "/twitter-image.png", "/site/board.webp", "/site/phone-board.png"]) {
    expect(proxy(new NextRequest(`http://localhost:3000${path}`)).headers.get("x-middleware-next"), path).toBe("1");
  }
  // Only those paths: /privacy-old or /terms/x still need a session.
  expect(proxy(new NextRequest("http://localhost:3000/privacy-old")).status).toBe(307);
  expect(proxy(new NextRequest("http://localhost:3000/terms/x")).status).toBe(307);
  expect(proxy(new NextRequest("http://localhost:3000/dpa/x")).status).toBe(307);
  expect(isPublicPath("/vs/monday")).toBe(true);
  expect(isPublicPath("/vs")).toBe(false);
});

test("the favicon, Apple icon, manifest and its PNG icons are public", () => {
  for (const path of ["/icon.svg", "/apple-icon", "/apple-icon-1a2b3c", "/apple-icon.png", "/manifest.webmanifest", "/icons/192", "/icons/512"]) {
    expect(proxy(new NextRequest(`http://localhost:3000${path}`)).headers.get("x-middleware-next"), path).toBe("1");
  }
  // Only the two sizes the manifest lists.
  expect(isPublicPath("/icons/64")).toBe(false);
  expect(isPublicPath("/icons")).toBe(false);
});

// A session cookie may be stale (expired, or from a reset database): only the page can tell, so / passes through and
// the landing page sends people with a real session to My Work. Redirecting here locked stale cookies out of /.
test("/ with a session cookie passes through to the page; the legal pages stay readable", () => {
  const cookie = { cookie: "better-auth.session_token=abc.def" };
  expect(proxy(new NextRequest("http://localhost:3000/", { headers: cookie })).headers.get("x-middleware-next")).toBe("1");
  expect(proxy(new NextRequest("http://localhost:3000/privacy", { headers: cookie })).headers.get("x-middleware-next")).toBe("1");
});

test("other signed-in page requests pass through", () => {
  const req = new NextRequest("http://localhost:3000/my-work", { headers: { cookie: "better-auth.session_token=abc.def" } });
  expect(proxy(req).headers.get("x-middleware-next")).toBe("1");
});

test("agent and discovery routes are never sent to sign-in (Bearer or public)", () => {
  for (const path of ["/mcp", "/llms.txt", "/.well-known/security.txt", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-authorization-server/api/auth"]) {
    expect(proxy(new NextRequest(`http://localhost:3000${path}`)).headers.get("x-middleware-next"), path).toBe("1");
  }
  // /api/v1/* never reaches the proxy: the matcher already skips /api.
});

test("OAuth pages need a session and come back after sign-in", () => {
  const res = proxy(new NextRequest("http://localhost:3000/oauth/consent?client_id=c1&sig=s1"));
  expect(res.headers.get("location")).toBe("http://localhost:3000/sign-in?next=%2Foauth%2Fconsent%3Fclient_id%3Dc1%26sig%3Ds1");
  expect(proxy(new NextRequest("http://localhost:3000/oauth/account?sig=s1")).status).toBe(307);
});

test("signed-in page requests carry the requested path for the trip back from onboarding", () => {
  const cookie = { cookie: "better-auth.session_token=abc.def" };
  const res = proxy(new NextRequest("http://localhost:3000/boards/abc?view=kanban", { headers: cookie }));
  expect(res.headers.get("x-middleware-next")).toBe("1");
  expect(res.headers.get("x-middleware-request-x-tuesday-path")).toBe("/boards/abc?view=kanban");
  const rsc = proxy(new NextRequest("http://localhost:3000/boards/abc?_rsc=1x2y", { headers: cookie }));
  expect(rsc.headers.get("x-middleware-request-x-tuesday-path")).toBe("/boards/abc");
});

test("a magic-link error never travels into next; sign-in gets it on its own", () => {
  expect(proxy(new NextRequest("http://localhost:3000/boards/abc?error=INVALID_TOKEN")).headers.get("location"))
    .toBe("http://localhost:3000/sign-in?next=%2Fboards%2Fabc&error=INVALID_TOKEN");
  expect(proxy(new NextRequest("http://localhost:3000/my-work?error=INVALID_TOKEN")).headers.get("location"))
    .toBe("http://localhost:3000/sign-in?next=%2Fmy-work&error=INVALID_TOKEN");
});

test("a used magic link that lands on / still shows its message on sign-in", () => {
  expect(proxy(new NextRequest("http://localhost:3000/?error=INVALID_TOKEN")).headers.get("location"))
    .toBe("http://localhost:3000/sign-in?error=INVALID_TOKEN");
});

test("public form pages never go to sign-in", () => {
  expect(proxy(new NextRequest("http://localhost:3000/f/abc123XYZ_-")).headers.get("x-middleware-next")).toBe("1");
  expect(proxy(new NextRequest("http://localhost:3000/f/abc123XYZ_-", { headers: { cookie: "better-auth.session_token=abc.def" } })).headers.get("x-middleware-next")).toBe("1");
  // Only /f/<token>: other paths that start with f still need a session.
  expect(proxy(new NextRequest("http://localhost:3000/folders/abc")).status).toBe(307);
});

test("the unsubscribe page is public", () => {
  expect(proxy(new NextRequest("http://localhost:3000/unsubscribe?t=abc")).headers.get("x-middleware-next")).toBe("1");
});

// The marketing site sells Tuesday Cloud, and its legal pages name the company that runs it: neither is true of
// somebody else's server.
test("a self-hosted server has no marketing site: / opens the app and the site's pages are not found", () => {
  vi.stubEnv("TUESDAY_PLANS", "");
  expect(proxy(new NextRequest("http://localhost:3000/")).headers.get("location")).toBe("http://localhost:3000/my-work");
  expect(proxy(new NextRequest("http://localhost:3000/?error=INVALID_TOKEN")).headers.get("location"))
    .toBe("http://localhost:3000/sign-in?error=INVALID_TOKEN");
  const cookie = { cookie: "better-auth.session_token=abc.def" };
  for (const path of ["/privacy", "/terms", "/dpa", "/pricing", "/contact", "/self-hosted", "/vs/monday", "/pricing/opengraph-image-1a2b3c", "/sitemap.xml"]) {
    for (const headers of [{}, cookie]) {
      expect(proxy(new NextRequest(`http://localhost:3000${path}`, { headers })).headers.get("x-middleware-rewrite"), path)
        .toBe("http://localhost:3000/not-on-this-server");
    }
  }
  // What the app itself needs stays public.
  for (const path of ["/f/abc", "/unsubscribe", "/llms.txt", "/robots.txt", "/icon.svg", "/manifest.webmanifest"]) {
    expect(proxy(new NextRequest(`http://localhost:3000${path}`)).headers.get("x-middleware-next"), path).toBe("1");
  }
});

test("TUESDAY_SITE turns the marketing site on or off whatever the plans say", () => {
  vi.stubEnv("TUESDAY_PLANS", "");
  vi.stubEnv("TUESDAY_SITE", "on");
  expect(proxy(new NextRequest("http://localhost:3000/pricing")).headers.get("x-middleware-next")).toBe("1");
  vi.stubEnv("TUESDAY_PLANS", "cloud");
  vi.stubEnv("TUESDAY_SITE", "off");
  expect(proxy(new NextRequest("http://localhost:3000/")).headers.get("location")).toBe("http://localhost:3000/my-work");
});
