import { expect, test } from "vitest";
import { ABOUT } from "./about";
import { CASE_STUDY } from "./case-study";
import { COMPARE } from "./compare";
import { BANNED_WORDS, CONTACT, FAQ, LEGAL, META, PRICING, SECTIONS, usd } from "./content";
import { GUIDES, guideMetadata } from "./guides";
import { PAGES } from "./pages";

test.each(Object.values(GUIDES))("$slug fits a search result and stands on its own", (g) => {
  expect(g.metaTitle.length).toBeLessThanOrEqual(60);
  expect(g.description.length).toBeLessThanOrEqual(155);
  expect(g.answer.split(/(?<=\.)\s/)).toHaveLength(2);
  expect(g.faq.length).toBeGreaterThanOrEqual(3);
  expect(g.related.length).toBeGreaterThanOrEqual(2);
  expect(g.related.length).toBeLessThanOrEqual(3);
  for (const r of g.related) expect(PAGES.map((p) => p.path)).toContain(r.href);
  const all = JSON.stringify(g).toLowerCase();
  for (const w of [...BANNED_WORDS, "free plan", "cheaper than everyone", "—"]) expect(all, w).not.toContain(w.toLowerCase());
});

test("every answer page is in the registry under its slug", () => {
  for (const g of Object.values(GUIDES)) expect(PAGES.map((p) => p.path)).toContain(`/${g.slug}`);
  expect(Object.keys(GUIDES)).toEqual(["pricing", "self-hosted", "mcp-server", "sales-email", "open-source-monday-alternative"]);
});

test("titles and descriptions are unique across every page of the site", () => {
  const pages = [
    META,
    CONTACT.meta,
    LEGAL.privacy,
    LEGAL.terms,
    LEGAL.dpa,
    ...Object.values(COMPARE).map((r) => ({ title: r.title, description: r.description })),
    ...Object.values(GUIDES).map((g) => ({ title: g.metaTitle, description: g.description })),
    { title: ABOUT.metaTitle, description: ABOUT.description },
    { title: CASE_STUDY.page.metaTitle, description: CASE_STUDY.page.description },
  ];
  expect(pages).toHaveLength(PAGES.length);
  expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
  expect(new Set(pages.map((p) => p.description)).size).toBe(pages.length);
  for (const p of pages) {
    // The landing page's title is the owner's approved wording (content.test.ts), one character over: theirs to shorten.
    if (p !== META) expect(p.title.length, p.title).toBeLessThanOrEqual(60);
    expect(p.description.length, p.title).toBeLessThanOrEqual(155);
  }
});

test("the prices are PRICING's, never typed", () => {
  const { team, growth, business, trialDays } = PRICING;
  expect(GUIDES.pricing.metaTitle).toBe(`Tuesday pricing: flat per team, from ${usd(team.yearly)} a month`);
  expect(GUIDES.pricing.answer).toBe(
    `Tuesday Cloud costs ${usd(team.yearly)} a month for up to ${team.members} members, ${usd(growth.yearly)} for up to ${growth.members} and ${usd(business.yearly)} with no limit, billed yearly. Every plan has every feature, and self-hosting is free.`,
  );
  expect(JSON.stringify(GUIDES.pricing.sections)).toContain(`${trialDays}-day trial`);
  expect(GUIDES["open-source-monday-alternative"].answer).toContain(`pay ${usd(team.yearly)} a month for a team of up to ${team.members}.`);
});

test("/pricing explains the trial, what isn't charged for, and how to pay", () => {
  const g = GUIDES.pricing;
  expect(g.title).toBe("One price for the whole team");
  expect(g.sections.map((s) => s.title)).toEqual(["How the trial works", "What you don't pay for"]);
  expect(g.faq.map((f) => f.q)).toEqual(["What does the cloud cost?", "What counts as a member?", "How do I pay?"]);
  expect(g.faq.slice(0, 2)).toEqual(FAQ.filter((f) => ["What does the cloud cost?", "What counts as a member?"].includes(f.q)));
  expect(JSON.stringify(g.sections)).toMatch(/90 days/);
});

test("/self-hosted says where the code is, what it needs, and that nothing is limited", () => {
  const g = GUIDES["self-hosted"];
  expect(g.title).toBe("Run Tuesday on your own server");
  expect(g.answer).toBe("Tuesday is open source under AGPL and free to self-host, with every feature and no member limit. It needs Node.js 22 or later and a Postgres database.");
  expect(g.sections.map((s) => s.title)).toEqual(["What you need", "How it goes", "What stays yours", "When the cloud is easier"]);
  expect(JSON.stringify(g)).not.toContain("at launch");
  expect(g.sections[1].code).toContain("git clone https://github.com/isAlmogK/tuesdaywork.git tuesday");
  expect(JSON.stringify(g)).toContain("TUESDAY_PLANS");
  expect(g.sections[0].points?.find((p) => p.includes("Postgres"))).toMatch(/hosted one such as Neon/);
  expect(g.faq.find((f) => /docker/i.test(f.q))?.a).toBe("Docker Compose starts Postgres today. An image for the app is next.");
});

test("/mcp-server gives the address, the steps from Connected apps and what keeps it safe, with the connect screen", () => {
  const g = GUIDES["mcp-server"];
  expect(g.title).toBe("Let Claude work on your boards");
  expect(g.sections.map((s) => s.title)).toEqual(["What an agent can do", "How to connect", "What keeps it safe"]);
  const connect = g.sections.find((s) => s.title === "How to connect")!;
  expect(JSON.stringify(connect)).toContain("https://tuesdaywork.com/mcp");
  expect(JSON.stringify(connect)).toContain("Settings → Connected apps");
  expect(connect.shot).toEqual({ name: "connect", alt: SECTIONS.box.groups.flatMap((x) => x.items).find((i) => i.id === "connect-ai")!.alt });
  expect(JSON.stringify(g.sections)).toContain("more than 20 items");
  expect(g.faq.find((f) => /teams/.test(f.q))?.a).toMatch(/OAuth.*every team.*personal token.*one team/s);
});

test("/sales-email walks the Sales steps with their screens and says what it needs", () => {
  const g = GUIDES["sales-email"];
  expect(g.title).toBe("Every reply to your outreach, read and sorted");
  const steps = SECTIONS.sales.steps;
  expect(g.sections.slice(0, 3).map((s) => [s.title, s.body])).toEqual(steps.map((s) => [s.title, s.body]));
  expect(g.sections.map((s) => s.shot?.name).filter(Boolean)).toEqual(["replies", "lead-rule", "reply-thread", "reply-summary"]);
  const alts = new Set(SECTIONS.box.groups.flatMap((x) => x.items).map((i) => i.alt));
  for (const s of g.sections) if (s.shot) expect(alts.has(s.shot.alt), s.title).toBe(true);
  expect(g.sections.at(-1)!.title).toBe("What you need");
  expect(g.faq.find((f) => f.q === "Does Tuesday send cold email?")).toEqual(FAQ.find((f) => f.q === "Does Tuesday send cold email?"));
});

test("/open-source-monday-alternative reuses /vs/monday's honest paragraph and steps, with the trademark line", () => {
  const g = GUIDES["open-source-monday-alternative"];
  expect(g.title).toBe("An open-source alternative to monday.com");
  expect(g.sections.map((s) => s.title)).toEqual(["What feels the same", "What is different", "What monday.com has that Tuesday doesn't", "Move a board across"]);
  expect(g.sections[2]!.body).toBe(COMPARE.monday.stay);
  expect(g.sections[3]!.steps).toEqual(COMPARE.monday.move);
  expect(g.related.map((r) => r.href)).toEqual(["/vs/monday", "/self-hosted", "/pricing"]);
  expect(g.trademark).toBe("monday.com");
});

test("a page's metadata: its own title, description and canonical address, for search and for sharing", () => {
  const g = GUIDES["mcp-server"];
  expect(guideMetadata(g)).toEqual({
    title: { absolute: g.metaTitle },
    description: g.description,
    alternates: { canonical: "https://tuesdaywork.com/mcp-server" },
    openGraph: { type: "website", siteName: "Tuesday", title: g.metaTitle, description: g.description, url: "https://tuesdaywork.com/mcp-server" },
    twitter: { card: "summary_large_image", title: g.metaTitle, description: g.description },
  });
});
