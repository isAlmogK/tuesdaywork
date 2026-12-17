import { expect, test } from "vitest";
import { CASE_STUDY } from "@/components/site/case-study";
import { GUIDES } from "@/components/site/guides";
import { PAGES } from "@/components/site/pages";
import { config, isAgentPath, isPublicPath } from "@/proxy";
import { isSitePath } from "./site-paths";

test("every public page is in the sitemap and opens without signing in", () => {
  for (const p of PAGES) if (p.path !== "/") expect(isSitePath(p.path), p.path).toBe(true);
  for (const p of PAGES) expect(isPublicPath(p.path) || p.path === "/", p.path).toBe(true);
});

test("the answer pages are site pages, and /mcp-server is a page, not the MCP endpoint", () => {
  for (const g of Object.values(GUIDES)) expect(isSitePath(`/${g.slug}`), g.slug).toBe(true);
  expect(isSitePath("/contact")).toBe(true);
  expect(isSitePath("/dpa")).toBe(true);
  expect(isSitePath("/mcp-server")).toBe(true);
  expect(isAgentPath("/mcp-server")).toBe(false);
  expect(isAgentPath("/mcp")).toBe(true);
  expect(isSitePath("/mcp")).toBe(false);
});

test("the sign-up page opens without a session, like sign-in, on every server", () => {
  const pages = new RegExp(`^${config.matcher[0]}$`);
  for (const path of ["/sign-in", "/sign-up"]) expect(pages.test(path), path).toBe(false);
  expect(pages.test("/boards/1")).toBe(true);
});

test("a page's own share images are public, so a link to it shares with its card", () => {
  for (const path of ["/pricing/opengraph-image", "/pricing/opengraph-image-1a2b3c", "/self-hosted/twitter-image.png", "/mcp-server/twitter-image-9z"]) {
    expect(isSitePath(path), path).toBe(true);
  }
  // Only those: other paths under a page still need a session.
  for (const path of ["/pricing/x", "/pricing-old", "/contact/opengraph", "/boards/opengraph-image"]) expect(isSitePath(path), path).toBe(false);
});

test("a page two levels down shares its card too, and only from its own path", () => {
  for (const path of [`${CASE_STUDY.path}/opengraph-image`, `${CASE_STUDY.path}/twitter-image-1a2b3c`]) expect(isSitePath(path), path).toBe(true);
  for (const path of [`${CASE_STUDY.path}/x`, "/customers/opengraph-image", "/customers/someone/opengraph-image", "/boards/1/opengraph-image"]) {
    expect(isSitePath(path), path).toBe(false);
  }
});
