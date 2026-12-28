import { COLUMN_TYPES, PLAN_MEMBERS, TRIAL_DAYS } from "@tuesday/core";
import { expect, test } from "vitest";
import { COLUMN_META } from "@/columns/meta";
import { CASE_STUDY } from "./case-study";
import { BANNED_WORDS, COMPARISON, CONTACT, CONTACT_SOURCES, FAQ, HERO, LEGAL, META, NAV, PRICES_TAX_NOTE, PRICING, PRICING_TABLE, SECTIONS, VS_LINKS, SIGN_UP, comparisonRow, contactLink, savePercent, usd } from "./content";
import { GUIDES } from "./guides";

test("prices match the owner's launch decision (2026-12-16: Team, Growth and Business, and no Free plan)", () => {
  expect(PRICING.team).toEqual({ name: "Team", yearly: 39, monthly: 47, members: 15, mailboxes: 2 });
  expect(PRICING.growth).toEqual({ name: "Growth", yearly: 79, monthly: 95, members: 50, mailboxes: 5 });
  expect(PRICING.business).toEqual({ name: "Business", yearly: 149, monthly: 179, members: null, mailboxes: 15 });
  expect(PRICING).not.toHaveProperty("free");
  expect(PRICING.extraMailbox).toBe(10);
  expect(PRICING.enterpriseFrom).toBe(499);
  expect(PRICING.trialDays).toBe(14);
  expect(PRICING.founding).toEqual({ teams: 100, yearly: 23.4, prepayTwoYears: 499, lockMonths: 24 });
  // Founding is 40% off the yearly Team price.
  expect(PRICING.founding.yearly).toBeCloseTo(PRICING.team.yearly * 0.6, 2);
});

test("the plans' members and the trial are the ones the app uses", () => {
  const { team, growth, business } = PRICING;
  expect({ team: team.members, growth: growth.members, business: business.members }).toEqual(PLAN_MEMBERS);
  expect(PRICING.trialDays).toBe(TRIAL_DAYS);
});

test("no copy offers a Free plan or claims to be cheaper than everyone", () => {
  const all = JSON.stringify({ META, HERO, NAV, SECTIONS, FAQ, SIGN_UP, COMPARISON });
  expect(all).not.toMatch(/free plan|free for up to|free has room|cheaper than every/i);
});

test("the price claim holds: at 8 members every compared tool's cheapest paid plan costs more than Team", () => {
  const { claim } = COMPARISON;
  expect(claim.fromMembers).toBe(8);
  for (const r of claim.cheapest) expect(r.perSeat * claim.fromMembers, r.name).toBeGreaterThan(PRICING.team.yearly);
  // It also holds where a team outgrows a plan: 16 members on Growth, 51 on Business.
  const cheapest = Math.min(...claim.cheapest.map((r) => r.perSeat));
  expect(cheapest * (PRICING.team.members + 1)).toBeGreaterThan(PRICING.growth.yearly);
  expect(cheapest * (PRICING.growth.members + 1)).toBeGreaterThan(PRICING.business.yearly);
  // One member fewer and it isn't true, so the number can't be rounded down.
  expect(cheapest * (claim.fromMembers - 1)).toBeLessThan(PRICING.team.yearly);
  for (const r of claim.cheapest) expect(claim.text).toContain(r.name);
  expect(claim.text).toContain(claim.asOf);
});

test("fair use rises from plan to plan", () => {
  for (const r of SECTIONS.pricing.fairUse.rows) {
    const [a, b, c] = r.values.map((v) => Number(v.replace(/[^0-9]/g, "")));
    expect(a, r.label).toBeLessThan(b!);
    expect(b, r.label).toBeLessThan(c!);
  }
});

test("rival prices are the US dollar list prices read on 16 December 2026, billed yearly, for a team of 10", () => {
  expect(COMPARISON.asOf).toBe("16 December 2026");
  expect(COMPARISON.note).toContain("16 December 2026");
  expect(COMPARISON.note).toContain("US dollars");
  expect(COMPARISON.rows.map((r) => [r.name, r.plan, r.perMonth])).toEqual([
    ["Tuesday", "Team", 39],
    ["monday.com", "Standard", 120],
    ["monday.com", "Pro", 190],
    ["Asana", "Starter", 109.9],
    ["Notion", "Plus", 100],
    ["ClickUp", "Business", 170],
    ["Notion", "Business", 200],
    ["Trello", "Standard", 50],
    ["Trello", "Premium", 100],
  ]);
  const cheapest = Object.fromEntries(COMPARISON.claim.cheapest.map((r) => [r.name, [r.plan, r.perSeat]]));
  expect(cheapest["monday.com"]).toEqual(["Basic", 9]);
  expect(cheapest.Asana).toEqual(["Starter", 10.99]);
  expect(cheapest.Notion).toEqual(["Plus", 10]);
  expect(cheapest.ClickUp).toEqual(["Core", 9]);
  expect(cheapest.Trello).toEqual(["Standard", 5]);
});

test("the pricing table leaves out the rows only the /vs pages use, so it doesn't grow", () => {
  expect(COMPARISON.rows.filter((r) => r.vsOnly).map((r) => `${r.name} ${r.plan}`)).toEqual(["Notion Business", "Trello Standard", "Trello Premium"]);
  expect(PRICING_TABLE.map((r) => `${r.name} ${r.plan}`)).toEqual(["Tuesday Team", "monday.com Standard", "monday.com Pro", "Asana Starter", "Notion Plus", "ClickUp Business"]);
});

test("the comparison starts with Tuesday at the Team price and carries its date", () => {
  expect(COMPARISON.rows[0]).toEqual({ name: "Tuesday", plan: "Team", perMonth: PRICING.team.yearly });
  expect(COMPARISON.note).toContain(COMPARISON.asOf);
});

test("monday has two rows, Standard at $120 and Pro at $190, each with its automation cap", () => {
  const monday = COMPARISON.rows.filter((r) => r.name === "monday.com");
  expect(monday).toEqual([
    { name: "monday.com", plan: "Standard", perMonth: 120, cap: "250 automation actions a month" },
    { name: "monday.com", plan: "Pro", perMonth: 190, cap: "25,000 automation actions a month" },
  ]);
  expect(comparisonRow("monday.com", "Pro").perMonth).toBe(190);
  expect(COMPARISON.note).toContain("monday.com/pricing");
  expect(COMPARISON.note).toContain("AI on monday uses monthly credits");
  // The pricing table keys its rows by company and plan.
  expect(new Set(COMPARISON.rows.map((r) => `${r.name} ${r.plan}`)).size).toBe(COMPARISON.rows.length);
});

test("Yearly says how much it saves, worked out from PRICING", () => {
  expect(savePercent(PRICING.team)).toBe(17);
  // One switch serves the three plans, so they save the same.
  expect([PRICING.growth, PRICING.business].map(savePercent)).toEqual([17, 17]);
  expect(savePercent({ yearly: 40, monthly: 50 })).toBe(20);
  expect(SECTIONS.pricing.yearly).toBe(`Yearly · save ${savePercent(PRICING.team)}%`);
  expect(SECTIONS.pricing.yearly).toBe("Yearly · save 17%");
});

test("the pricing cards: Team, Growth, Business and Self-host, each with an Included list", () => {
  const p = SECTIONS.pricing;
  expect(p.selfHost).toMatchObject({ name: "Self-host", blurb: "Your server, every feature", cta: "Read the self-host guide", href: "/self-hosted" });
  for (const list of [p.selfHost.included, p.team.included, p.growth.included, p.business.included]) expect(list.length).toBeGreaterThanOrEqual(3);
  // One plan is pointed out, as the owner asked (2026-12-17); the founding price has its own line on the card.
  expect(p.team.badge).toBe("Recommended");
  expect(p.team.usually).toBe("Usually $39, now");
  expect(p.team.billedFounding).toBe("a month for the first 100 teams, billed yearly");
  // One note under the cards, not one per card: the landing page, /pricing and /plan show it.
  expect(PRICES_TAX_NOTE).toBe("Prices are in US dollars, excluding VAT.");
});

test("the site offers the trial, and the waiting list is gone from its copy (owner, 2026-12-17)", () => {
  expect(SIGN_UP).toEqual({ cta: "Start your free trial", href: "/sign-up", note: "14 days with every feature. No card needed." });
  const all = JSON.stringify({ META, HERO, NAV, SECTIONS, FAQ, SIGN_UP, CONTACT, GUIDES }).toLowerCase();
  for (const old of ["waiting list", "on the list", "when tuesday opens"]) expect(all, old).not.toContain(old);
});

test("the founding price holds for the first 24 months, and every mention says so (owner, 2026-11-26)", () => {
  expect(PRICING.founding.lockMonths).toBe(24);
  expect(SECTIONS.pricing.team.lockFor).toBe("The founding price for your first 24 months. Or prepay two years for $499.");
  expect(SECTIONS.finalCall.body).toBe("The first 100 teams to choose a plan get Team at the founding price, $23.40 a month billed yearly, for their first 24 months.");
  expect(FAQ.find((f) => f.q === "How do I start?")!.a).toContain("$23.40 a month billed yearly, for their first 24 months.");
  // The old promise is gone from all the copy.
  const all = JSON.stringify({ SECTIONS, FAQ, HERO, META }).toLowerCase();
  for (const old of ["locked in", "as long as you stay", "as long as they stay", "subscription stays active"]) expect(all, old).not.toContain(old);
});

test("usd shows cents only when there are some", () => {
  expect(usd(39)).toBe("$39");
  expect(usd(23.4)).toBe("$23.40");
});

test("the FAQ has twelve questions, each asked once, each with an answer", () => {
  expect(FAQ).toHaveLength(12);
  expect(new Set(FAQ.map((f) => f.q)).size).toBe(12);
  for (const f of FAQ) expect(f.a.length).toBeGreaterThan(20);
});

test("the FAQ answers formulas and rollups right after importing from monday", () => {
  const i = FAQ.findIndex((f) => f.q === "Does it have formulas and rollups, like monday?");
  expect(FAQ[i - 1]?.q).toBe("Can I import from monday.com?");
  expect(FAQ[i]?.a).toMatch(/Formula column.*Rollup column.*Created and Last updated/s);
});

test("answers the several-teams question", () => {
  expect(FAQ.find((f) => f.q === "I work for more than one company. Do I have to switch?")?.a).toMatch(/every team/);
});

test("the metadata names the product and stays near 155 characters", () => {
  expect(META.title).toBe("Tuesday: open-source monday.com alternative with MCP built in");
  expect(META.canonical).toBe("https://tuesdaywork.com/");
  expect(META.description.length).toBeGreaterThan(120);
  expect(META.description.length).toBeLessThanOrEqual(155);
});

test("the hero quotes the Team price from PRICING", () => {
  expect(HERO.sub).toContain(`${usd(PRICING.team.yearly)} a month for a team of up to ${PRICING.team.members}`);
});

/** Every string in the site's copy, however deep. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

test("no copy uses the banned words or an em dash", () => {
  const all = strings({ PRICING, COMPARISON, SIGN_UP, HERO, NAV, SECTIONS, FAQ, META, CONTACT });
  expect(all.length).toBeGreaterThan(50);
  for (const s of all) {
    expect(s).not.toMatch(/seamless|unlock|supercharge|revolutioni[sz]e|all-in-one/i);
    expect(s).not.toContain("—");
  }
});

test("the hero says what the owner approved (title and sub 2026-12-17, the rest 2026-11-26)", () => {
  expect(HERO.eyebrow).toBe("Open-source alternative to monday.com, Asana and ClickUp");
  expect(HERO.title).toBe("Work management and a sales CRM in one, with the AI you already use.");
  expect(HERO.sub).toBe("Boards, automations, forms and docs, plus a sales pipeline that turns email replies into leads. Claude, Cursor and Codex connect through MCP and do real work on your boards, with no AI add-on to buy. Free to self-host, or $39 a month for a team of up to 15.");
  expect(META.title).toBe("Tuesday: open-source monday.com alternative with MCP built in");
});

test("no banned words anywhere in the site's copy", () => {
  const all = JSON.stringify({ META, HERO, NAV, SECTIONS, FAQ, SIGN_UP, CONTACT }).toLowerCase();
  for (const w of BANNED_WORDS) expect(all, w).not.toContain(w.toLowerCase());
});

test("What's in the box groups its features; Calendar and Timeline end Plan, and nothing is Coming at launch", () => {
  const { box } = SECTIONS;
  expect(box.groups.map((g) => [g.name, g.color])).toEqual([
    ["Plan", "blue"], ["Stay on top", "gray"], ["Automate", "purple"], ["Sales email", "cyan"], ["Collect", "teal"], ["Docs and files", "indigo"],
    ["Connect", "pink"],
  ]);
  expect(box.groups.map((g) => g.items.map((i) => i.id))).toEqual([
    ["boards", "kanban", "subitems", "formulas", "item-panel", "calendar"],
    ["my-work", "inbox", "email-notifications", "workspace"],
    ["automations", "rules", "runs"],
    ["replies", "email-on-items", "lead-rules", "reply-summary", "mailbox-boards"],
    ["form-builder", "public-forms"],
    ["docs", "files", "file-viewer"],
    ["connect-ai", "import", "activity"],
  ]);
  const items = box.groups.flatMap((g) => g.items);
  // Calendar and Timeline are built (spec decision 9: the line drops Google Calendar sync until that ships).
  expect(items.filter((i) => i.atLaunch).map((i) => i.id)).toEqual([]);
  const calendar = items.find((i) => i.id === "calendar")!;
  expect([calendar.term, calendar.text]).toEqual(["Calendar and Timeline", "Any Date or Timeline column as a month, and Timeline columns as a Gantt chart."]);
  expect(box.atLaunch).toBe("Coming at launch");
  // Every screenshot has alt text; Calendar is a coded demo with its own description.
  expect(items.filter((i) => !i.alt).map((i) => i.id)).toEqual(["calendar"]);
});

test("Sales email is the box's seventh group, after Automate, in cyan, with the spec's five items and their alt text", () => {
  const groups = SECTIONS.box.groups;
  expect(groups).toHaveLength(7);
  const sales = groups.find((g) => g.name === "Sales email")!;
  expect(groups[groups.indexOf(sales) - 1]?.name).toBe("Automate");
  expect(sales.color).toBe("cyan");
  expect(sales.items.map((i) => [i.id, i.term, i.text])).toEqual([
    ["replies", "Replies", "Every reply to your outreach in one list, with a label and a reason."],
    ["email-on-items", "Email on items", "Threads on the item, next to its updates. Write and reply from there."],
    ["lead-rules", "Leads from replies", "A rule turns an interested reply into an item with its contact."],
    ["reply-summary", "Daily summary", "Each morning: yesterday's replies by label, and why people said no."],
    ["mailbox-boards", "One mailbox, several boards", "Tick the boards a mailbox works with. Set once."],
  ]);
  for (const i of sales.items) expect(i.alt?.length ?? 0, i.id).toBeGreaterThan(40);
  expect(sales.items.some((i) => i.atLaunch)).toBe(false);
});

test("the Sales section has the spec's head, three steps with their demos' descriptions and its small print", () => {
  const s = SECTIONS.sales;
  expect([s.label, s.title, s.intro]).toEqual([
    "Sales",
    "Every reply to your outreach, read and sorted.",
    "Connect the Google mailbox you send from. Tuesday reads each reply, tells you which ones need you, and turns the interested ones into items on your board.",
  ]);
  expect(s.steps.map((st) => [st.title, st.body])).toEqual([
    ["Replies, labelled", "Hot, a question, not now, not interested, out of office: each reply gets a label and the reason for it. The ones that need you are on top."],
    ["Interested people become items", "A rule creates the item and the contact, fills in the company and campaign from Instantly or your own lookup, and tells the owner."],
    ["Answer from the item", "The thread sits on the item, next to your team's notes. Reply from there, as the mailbox they wrote to."],
  ]);
  for (const st of s.steps) expect(st.alt.length, st.title).toBeGreaterThan(40);
  expect(s.slider).toEqual({ label: "Sales steps", previous: "Previous step", next: "Next step" });
  expect(s.smallPrint).toBe("Works with Google Workspace mailboxes. AI labels use your team's Anthropic key. Instantly is optional.");
  // No banned word in the new copy.
  const all = strings({ s, box: SECTIONS.box.groups.find((g) => g.name === "Sales email") }).join(" ").toLowerCase();
  for (const w of ["seamless", "unlock", "supercharge", ...BANNED_WORDS.map((b) => b.toLowerCase())]) expect(all, w).not.toContain(w);
});

test("the FAQ says Tuesday doesn't send cold email", () => {
  expect(FAQ.find((f) => f.q === "Does Tuesday send cold email?")?.a).toBe(
    "No. Tools like Instantly send the campaign. Tuesday reads the replies from your Google mailbox, labels them, and lets you answer one person at a time from the item.",
  );
});

test("nothing on the page says Tuesday syncs with Google Calendar yet", () => {
  expect(JSON.stringify({ SECTIONS, FAQ, HERO, META })).not.toMatch(/google calendar/i);
});

test("the agent inside Tuesday has its own section, Coming soon (it is on hold), with the owner's copy", () => {
  expect(SECTIONS.inAppAgent).toEqual({
    label: "Built in",
    title: "Or ask the agent inside Tuesday.",
    body: "Add your team's Anthropic key in Settings and chat with an agent that knows your boards. It plans the week, updates items and tidies groups, and every change goes in the activity log with undo.",
    badge: "Coming soon",
  });
  expect(SECTIONS.agents).not.toHaveProperty("comingSoon");
});

test("What's next keeps only free guest roles, Coming soon, and nothing else claims them", () => {
  expect(SECTIONS.next.items.map((i) => i.title)).toEqual(["Free guest and viewer roles"]);
  expect(SECTIONS.next.badge).toBe("Coming soon");
  // The agent has its own section and Calendar is built, so neither is listed under What's next.
  const all = JSON.stringify({ SECTIONS, FAQ }).toLowerCase();
  for (const thing of ["agent inside tuesday", "calendar"]) {
    for (const i of SECTIONS.next.items) expect(`${i.title} ${i.body}`.toLowerCase()).not.toContain(thing);
  }
  // The agent is on hold: it is coming soon, never "at launch".
  expect(FAQ.find((f) => f.q === "Do I need an AI key?")!.a).toMatch(/An agent inside Tuesday that uses your team's key is coming soon\.$/);
  expect(JSON.stringify({ SECTIONS: { ...SECTIONS, box: undefined }, FAQ }).toLowerCase()).not.toContain("coming at launch");
  expect(all).not.toContain("guests are free");
  expect(SECTIONS.pricing.fairUse.extra).toContain("Free guest and viewer roles are coming soon.");
});

test("the founder signs with their full name, linked to almog.io", () => {
  expect(SECTIONS.founder).toMatchObject({ signature: "Almog Koren", signatureUrl: "https://almog.io", role: "Founder of Tuesday" });
  // The company name stays in the footer's copyright (and the legal pages), not under the signature.
  expect(SECTIONS.footer.copyright).toBe("© 2026 Almog Ventures OÜ · Registry code 17462207 · Juhkentali 8, 10132 Tallinn, Estonia");
});

test("nav anchors match the sections the page renders, and /vs links cover the five rivals", () => {
  expect(NAV.links.map((l) => l.href)).toEqual(["#agents", "#product", "#pricing", "#self-host"]);
  expect(VS_LINKS.map((v) => v.slug)).toEqual(["monday", "asana", "clickup", "trello", "notion"]);
  // The case study has the place the FAQ had; the FAQ stays in the footer (owner, 2026-12-17).
  expect(NAV.caseStudy).toEqual({ label: "Case study", href: CASE_STUDY.path });
  // The open-source repository, in the top bar and under the hero's buttons.
  const repo = "https://github.com/isAlmogK/tuesdaywork";
  expect(NAV.github).toEqual({ label: "GitHub", href: repo });
  expect(HERO.code).toEqual({ label: "Code on GitHub", href: repo });
});

test("the founder's note is the owner's four paragraphs, with the Team price from PRICING", () => {
  const p = SECTIONS.founder.paragraphs;
  expect(p).toHaveLength(4);
  expect(p[0]).toBe("I've run teams on monday.com, and on Asana and ClickUp before it. A board of coloured statuses is still the clearest way I know to see what a team is doing. The tools around it went the wrong way.");
  expect(p[2]).toBe("I wanted something new: a board that stays fast and calm, and one that connects to every other tool I use through the AI I already pay for. monday added an MCP server, but it couldn't do the work I needed from it.");
  expect(p[3]).toContain(`A team of up to ${PRICING.team.members} pays ${usd(PRICING.team.yearly)} a month, or nothing if you host it yourself.`);
  expect(p[3]).toBe("So I built Tuesday. The board you know, open source, with an MCP server at its core, so Claude, Cursor or Codex can read and change your work as easily as you can. No AI credits, no seats to count. A team of up to 15 pays $39 a month, or nothing if you host it yourself. We run our own work on it.");
});

test("no copy charges per member or per seat", () => {
  const cost = FAQ.find((f) => f.q === "What does the cloud cost?")!.a;
  expect(cost).toContain("Team is $39 a month for up to 15 members, Growth is $79 for up to 50, and Business is $149 with no limit on members, billed yearly.");
  expect(cost).toContain("Billed monthly they are $47, $95 and $179.");
  expect(cost).not.toMatch(/a member\b|per member|per seat/);
  expect(SECTIONS.pricing.team.included[0]).toBe("Up to 15 members, with no per-seat charge");
  expect(SECTIONS.pricing.growth.included[0]).toBe("Up to 50 members, with no per-seat charge");
  expect(SECTIONS.pricing.business.included[0]).toBe("No limit on members");
  expect(SECTIONS.hosting.cloud.price).toBe("From $39 a month for up to 15 members");
});

test("the column types section lists core's 25 types, in the app's order, with the app's names", () => {
  const { types, title } = SECTIONS.columns;
  expect(types.map((t) => t.type)).toEqual([...COLUMN_TYPES]);
  for (const t of types) expect(t.name, t.type).toBe(COLUMN_META[t.type].label);
  expect(title).toBe(`${COLUMN_TYPES.length} column types`);
});

test("Works with names the clients Connected apps has guides for, as text", () => {
  expect(SECTIONS.agents.worksWith.names).toEqual(["Claude", "Claude Code", "Cursor", "VS Code", "Codex"]);
});

test("Move from monday has three steps: export or copy, import, invite", () => {
  expect(SECTIONS.move.steps.map((s) => s.title)).toEqual(["Export or copy", "Import", "Invite the team"]);
});

test("Your data says where data lives, as the FAQ does, and that all of it can be exported", () => {
  const data = SECTIONS.hosting.data;
  expect(data.title).toBe("Your data");
  expect(data.lines.join(" ")).toContain("Row-level security");
  expect(data.lines).toContain(FAQ.find((f) => f.q === "Where is my data?")!.a.replace(/^In Postgres\. /, ""));
  expect(data.lines.join(" ")).toContain("AGPL");
  expect(data.lines.join(" ")).toContain("Export everything");
  expect(SECTIONS.hosting.leave).toMatch(/^Leave any time, with everything: /);
  const out = FAQ.find((f) => f.q === "Can I get my data out?")!.a;
  for (const word of ["CSV", "Markdown", "PDF", "JSON", "up to 1 GB"]) expect(out).toContain(word);
});

test("the footer says who makes Tuesday, and groups its links: the page's sections, the comparisons, then the rest", () => {
  const { footer } = SECTIONS;
  expect(footer.madeBy).toEqual({ before: "Made by", name: "Almog Koren", url: "https://almog.io" });
  expect(footer.groups.map((g) => g.title)).toEqual(["Product", "Compare", "More"]);
  const [product, compare, more] = footer.groups;
  // The answer pages are pages; the rest are the landing page's sections.
  expect(product.links).toEqual([
    { label: "Agents", href: "/#agents" },
    { label: "Features", href: "/#product" },
    { label: "Pricing", href: "/pricing" },
    { label: "Self-host", href: "/self-hosted" },
    { label: "MCP server", href: "/mcp-server" },
    { label: "Sales email", href: "/sales-email" },
    { label: "FAQ", href: "/#faq" },
  ]);
  expect(compare.links.map((l) => l.label)).toEqual(["vs monday.com", "vs Asana", "vs ClickUp", "vs Trello", "vs Notion"]);
  expect(compare.links.map((l) => l.href)).toEqual(VS_LINKS.map((v) => `/vs/${v.slug}`));
  expect(more.links).toEqual([
    { label: "About", href: "/about" }, { label: "GitHub", href: footer.githubUrl }, { label: "Docs for agents", href: "/llms.txt" },
    { label: "Pagetrail", href: "https://pagetrail.app" }, { label: "Contact", href: "/contact?source=footer" }, { label: "Sign in", href: "/sign-in" },
  ]);
  expect(footer.legal).toEqual([{ label: "Privacy", href: "/privacy" }, { label: "Terms", href: "/terms" }, { label: "Data processing", href: "/dpa" }]);
});

test("the Pagetrail section marks the built-in connection and the bundle as coming, and quotes no bundle price", () => {
  const { pagetrail } = SECTIONS;
  // The same credit as the footer's "Made by Almog Koren".
  expect(pagetrail.label).toBe(`Also made by ${SECTIONS.footer.madeBy.name}`);
  expect(pagetrail.url).toBe("https://pagetrail.app");
  expect(pagetrail.next.badge).toBe("Coming soon");
  expect(pagetrail.next.items.map((i) => i.title)).toEqual(["Reads on the item", "One plan for both"]);
  expect(JSON.stringify(pagetrail)).not.toMatch(/\$\d/);
});

test("the contact page: its title, the message after sending, and the sources the site links from", () => {
  expect(CONTACT.title).toBe("Talk to us");
  expect(CONTACT.sent).toBe("Thanks. We read every message and reply by email, usually within one working day.");
  expect(CONTACT_SOURCES).toEqual(["footer", "pricing", "faq"]);
  expect(CONTACT_SOURCES.map(contactLink)).toEqual(["/contact?source=footer", "/contact?source=pricing", "/contact?source=faq"]);
  expect(NAV.contact).toEqual({ label: "Contact", href: "/contact" });
  expect(SECTIONS.faq.more).toEqual({ before: "Another question?", link: "Contact us" });
  expect(SECTIONS.pricing.enterprise).toBe("Need higher limits or a signed contract? Enterprise starts at $499 a month.");
  expect(SECTIONS.pricing.enterpriseLink).toBe("Contact us");
  expect(CONTACT.meta.description.length).toBeLessThanOrEqual(160);
});

test("the legal pages have their own titles and descriptions", () => {
  expect(LEGAL.privacy).toEqual({ title: "Privacy: Tuesday", description: "What Tuesday collects, why, where it is kept, who else handles it and how to have it removed." });
  expect(LEGAL.terms).toEqual({ title: "Terms: Tuesday", description: "The terms for using Tuesday Cloud: trial, plans, your data, customer logos and how to leave." });
});
