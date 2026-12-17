import { CASE_STUDY_PATH } from "@/lib/site-paths";

/**
 * Every public page of the site and the day its content last changed (ISO). The sitemap, robots' test and the legal
 * pages' "Last updated" line read it: change a page's words, change its date here.
 */
export const PAGES: readonly { path: string; updated: string }[] = [
  // Prices in US dollars and the agent Coming soon.
  { path: "/", updated: "2026-12-17" },
  { path: "/contact", updated: "2026-12-16" },
  // The legal pages for the launch.
  { path: "/privacy", updated: "2026-12-17" },
  { path: "/terms", updated: "2026-12-17" },
  { path: "/dpa", updated: "2026-12-17" },
  // Prices in US dollars (read on 16 December), a shorter description and the trademark line.
  { path: "/vs/monday", updated: "2026-12-17" },
  { path: "/vs/asana", updated: "2026-12-17" },
  { path: "/vs/clickup", updated: "2026-12-17" },
  { path: "/vs/trello", updated: "2026-12-17" },
  { path: "/vs/notion", updated: "2026-12-17" },
  // The answer pages (components/site/guides.ts).
  { path: "/pricing", updated: "2026-12-17" },
  { path: "/self-hosted", updated: "2026-12-17" },
  { path: "/mcp-server", updated: "2026-12-17" },
  { path: "/sales-email", updated: "2026-12-17" },
  { path: "/open-source-monday-alternative", updated: "2026-12-17" },
  // The case study of the owner's other company (components/site/case-study.ts).
  { path: CASE_STUDY_PATH, updated: "2026-12-17" },
  // Who makes Tuesday (components/site/about.ts).
  { path: "/about", updated: "2026-12-17" },
];

/** A page's date. A path that isn't in PAGES is a mistake, so it throws. */
export function pageUpdated(path: string): string {
  const page = PAGES.find((p) => p.path === path);
  if (!page) throw new Error(`${path} is not in PAGES`);
  return page.updated;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-16" → "16 December 2026", the same on every server whatever its locale. */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m! - 1]} ${y}`;
}
