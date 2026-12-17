import { expect, test } from "vitest";
import { COMPARE } from "./compare";
import { longDate, pageUpdated, PAGES } from "./pages";

test("the registry lists the landing page, contact, the legal pages and every comparison, each once", () => {
  const paths = PAGES.map((p) => p.path);
  for (const p of ["/", "/contact", "/privacy", "/terms", "/dpa"]) expect(paths).toContain(p);
  for (const slug of Object.keys(COMPARE)) expect(paths).toContain(`/vs/${slug}`);
  expect(new Set(paths).size).toBe(paths.length);
});

test("every page's date is a real ISO day", () => {
  for (const p of PAGES) {
    expect(p.updated, p.path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(new Date(`${p.updated}T00:00:00Z`).toISOString().slice(0, 10), p.path).toBe(p.updated);
  }
});

test("pageUpdated returns a page's date and refuses a path that isn't a page", () => {
  expect(pageUpdated("/privacy")).toBe(PAGES.find((p) => p.path === "/privacy")!.updated);
  expect(() => pageUpdated("/nowhere")).toThrow(/\/nowhere/);
});

test("longDate writes an ISO day the way the site does", () => {
  expect(longDate("2026-12-16")).toBe("16 December 2026");
  expect(longDate("2026-11-01")).toBe("1 November 2026");
  expect(longDate("2027-01-09")).toBe("9 January 2027");
});
