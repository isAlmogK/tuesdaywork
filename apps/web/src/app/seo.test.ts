import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { META } from "@/components/site/content";
import { markSvg } from "@/components/site/mark-shape";
import { pageUpdated, PAGES } from "@/components/site/pages";
import manifest from "./manifest";
import robots from "./robots";
import sitemap from "./sitemap";

beforeEach(() => { vi.stubEnv("TUESDAY_SITE", "on"); });
afterEach(() => { vi.unstubAllEnvs(); });

test("a self-hosted server keeps crawlers out of everything but form links", () => {
  vi.stubEnv("TUESDAY_SITE", "off");
  expect(robots()).toEqual({ rules: { userAgent: "*", allow: "/f/", disallow: "/" } });
});

// /f/ is not disallowed: Twitterbot and LinkedInBot skip pages robots.txt blocks, so a form link would share with no card.
// Form pages stay out of search through their noindex meta (forms/share-card.ts).
test("robots allows the public pages, hides the app and points at the sitemap", () => {
  const r = robots();
  const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
  expect(rule.userAgent).toBe("*");
  expect(rule.allow).toEqual(["/", "/mcp-server"]);
  expect(rule.disallow).toEqual([
    "/my-work", "/boards", "/docs", "/folders", "/workspaces", "/inbox", "/settings", "/plan", "/onboarding", "/sign-in", "/sign-up", "/accept-invite", "/api/",
    "/oauth/", "/mcp",
  ]);
  expect(rule.disallow).not.toContain("/f/");
  expect(r.sitemap).toBe("https://tuesdaywork.com/sitemap.xml");
});

/** The rule robots.txt applies to a path: the longest matching Allow or Disallow wins, and Allow wins a tie. */
function allowed(path: string) {
  const r = robots();
  const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
  const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
  const match = (rules: string[]) => Math.max(-1, ...rules.filter((x) => path.startsWith(x)).map((x) => x.length));
  return match(list(rule.allow)) >= match(list(rule.disallow));
}

test("the MCP server's page is open to crawlers while the MCP endpoint is not", () => {
  expect(allowed("/mcp-server")).toBe(true);
  expect(allowed("/mcp")).toBe(false);
  expect(allowed("/mcp/sse")).toBe(false);
});

test("every page in the registry is open to crawlers", () => {
  for (const p of PAGES) expect(allowed(p.path), p.path).toBe(true);
});

test("the sitemap lists every page in the registry, on the canonical origin, in its order", () => {
  expect(sitemap().map((e) => e.url)).toEqual(PAGES.map((p) => `https://tuesdaywork.com${p.path}`));
  expect(sitemap().map((e) => e.url)).toEqual(expect.arrayContaining([
    "https://tuesdaywork.com/", "https://tuesdaywork.com/contact", "https://tuesdaywork.com/privacy", "https://tuesdaywork.com/terms", "https://tuesdaywork.com/dpa",
    "https://tuesdaywork.com/vs/monday", "https://tuesdaywork.com/vs/asana", "https://tuesdaywork.com/vs/clickup",
    "https://tuesdaywork.com/vs/trello", "https://tuesdaywork.com/vs/notion",
  ]));
});

test("the manifest names Tuesday, opens My Work, uses the mark's colours and lists 192 and 512 PNGs plus the SVG", () => {
  const m = manifest();
  expect(m.name).toBe("Tuesday");
  expect(m.short_name).toBe("Tuesday");
  expect(m.description).toBe(META.description);
  expect(m.start_url).toBe("/my-work");
  expect(m.display).toBe("standalone");
  expect(m.theme_color).toBe("#14213a");
  expect(m.background_color).toBe("#ffffff");
  expect(m.icons).toEqual([
    { src: "/icons/192", sizes: "192x192", type: "image/png" },
    { src: "/icons/512", sizes: "512x512", type: "image/png" },
    { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
  ]);
});

test("icon.svg is the shared mark, so the favicon can't drift from the logo and the PNGs", () => {
  expect(readFileSync(new URL("./icon.svg", import.meta.url), "utf8").trim()).toBe(markSvg());
  expect(markSvg()).toBe(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="4" fill="#14213a"/>' +
      '<rect x="5" y="5.5" width="14" height="3.5" rx="1" fill="#ffffff"/><rect x="10.25" y="10.75" width="3.5" height="8" rx="1" fill="#ffffff"/></svg>',
  );
});

test("each sitemap entry carries its own page's date, never the moment it is read", () => {
  for (const e of sitemap()) {
    const path = new URL(e.url).pathname;
    expect(e.lastModified, path).toBe(pageUpdated(path));
  }
});
