import { expect, test } from "vitest";
import { isSitePath } from "@/lib/site-paths";
import { ABOUT } from "./about";
import { CASE_STUDY } from "./case-study";
import { COMPANY } from "./company";
import { BANNED_WORDS, PRICING, SECTIONS } from "./content";
import { llmsAbout } from "./llms-about";
import { PAGES } from "./pages";

const all = JSON.stringify(ABOUT);

test("the About page is public, in the sitemap and in llms.txt, with its own share image", () => {
  expect(ABOUT.path).toBe("/about");
  expect(PAGES.map((p) => p.path)).toContain(ABOUT.path);
  expect(isSitePath(ABOUT.path)).toBe(true);
  expect(isSitePath(`${ABOUT.path}/opengraph-image-1a2b3c`)).toBe(true);
  expect(llmsAbout(true)).toContain(`- [${ABOUT.metaTitle}](https://tuesdaywork.com/about): ${ABOUT.description}`);
  expect(llmsAbout(false)).not.toContain("/about");
});

test("it names the maker and the company; the company's details stay in the footer", () => {
  expect(ABOUT.answer).toContain(SECTIONS.founder.signature);
  expect(ABOUT.answer).toContain(COMPANY.name);
  expect(all).not.toContain(COMPANY.registryCode);
  expect(all).not.toContain(COMPANY.address);
});

test("the other company has its own section with a story's picture, and links to the case study and its site", () => {
  expect(ABOUT.company).toMatchObject({ title: CASE_STUDY.section.title, href: CASE_STUDY.path, site: CASE_STUDY.site });
  expect(CASE_STUDY.stories.map((s) => s.id)).toContain(ABOUT.company.story);
  expect(ABOUT.company.stories).toEqual(CASE_STUDY.stories.map((s) => ({ title: s.title, workspace: s.workspace })));
});

test("Pagetrail has its own section, and contact goes to the contact form", () => {
  expect(ABOUT.pagetrail.url).toBe(SECTIONS.pagetrail.url);
  expect(ABOUT.cta.href).toBe("/contact");
});

test("every promise is one the site already makes, and links to the page that makes it", () => {
  expect(ABOUT.promises.rows.map((r) => r.detail).join(" ")).toContain(`up to ${PRICING.team.members} members`);
  for (const r of ABOUT.promises.rows) expect(PAGES.map((p) => p.path), r.title).toContain(r.href);
  for (const w of [...BANNED_WORDS, "—", "export", "free plan", "waiting list"]) expect(all.toLowerCase(), w).not.toContain(w.toLowerCase());
  expect(all).not.toMatch(/customers (?:love|trust)|\d+ (?:teams|customers) use/i);
});

test("the founder's note on the landing page has a button to the About page", () => {
  expect(SECTIONS.founder.more).toEqual({ label: "More about Tuesday", href: ABOUT.path });
});
