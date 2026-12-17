import { expect, test } from "vitest";
import { COMPARE } from "./compare";
import { GUIDES } from "./guides";
import { llmsAbout } from "./llms-about";

test("llms.txt names what's built since landing v2, and not Google Calendar", () => {
  const about = llmsAbout(true);
  for (const s of ["24 column types", "files on items and on updates", "email", "workspace has a page", "create_automation", "in parts"]) {
    expect(about, s).toContain(s);
  }
  expect(about).not.toMatch(/google calendar/i);
});

test("llms.txt says what sales email does: replies labelled, leads from replies, threads on items", () => {
  const about = llmsAbout(true);
  for (const s of ["Google mailbox", "labels each reply", "interested replies into items", "thread"]) expect(about, s).toContain(s);
});

test("llms.txt gives the three plans, the trial and no Free plan", () => {
  const about = llmsAbout(true);
  for (const s of ["Team is $39", "up to 15 members", "Growth is $79", "up to 50", "Business is $149", "14-day trial", "self-host it for free"]) expect(about, s).toContain(s);
  expect(about).not.toMatch(/free plan|free for up to/i);
});

test("llms.txt lists the site's answer pages and comparisons, one line each, on the canonical origin", () => {
  const lines = llmsAbout(true).split("\n");
  for (const g of Object.values(GUIDES)) {
    expect(lines.filter((l) => l.includes(`(https://tuesdaywork.com/${g.slug})`)), g.slug).toEqual([`- [${g.metaTitle}](https://tuesdaywork.com/${g.slug}): ${g.description}`]);
  }
  for (const r of Object.values(COMPARE)) expect(lines, r.slug).toContain(`- [${r.title}](https://tuesdaywork.com/vs/${r.slug}): ${r.description}`);
});

test("a self-hosted server's llms.txt has no cloud prices or marketing pages", () => {
  const text = llmsAbout(false);
  expect(text).toContain("open-source work-management app");
  expect(text).not.toMatch(/\$\d|tuesdaywork\.com|trial/);
});
