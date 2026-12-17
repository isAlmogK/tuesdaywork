import { expect, test } from "vitest";
import { BANNED_WORDS, COMPARISON, usd, VS_LINKS } from "./content";
import { COMPARE, COMPARE_AS_OF, planPrices, trademarkLine } from "./compare";

test("every rival has sourced facts, and each plan's price is the one in COMPARISON", () => {
  for (const [slug, r] of Object.entries(COMPARE)) {
    for (const row of r.rows) expect(row.source, `${slug}: ${row.label}`).toMatch(/^https:\/\//);
    const price = r.rows.find((x) => x.label === "A team of 10, a month")!;
    expect(price.tuesday).toBe("$39");
    expect(price.them).toBe(planPrices(r.name, r.plans));
    for (const plan of r.plans) {
      const listed = COMPARISON.rows.find((x) => x.name === r.name && x.plan === plan);
      expect(listed, `${r.name} ${plan}`).toBeDefined();
      expect(price.them).toContain(`${usd(listed!.perMonth)} on ${plan}`);
      expect(r.summary).toContain(`${usd(listed!.perMonth)} on `);
    }
  }
});

test("/vs/monday prices both plans, each with its automation cap", () => {
  expect(COMPARE.monday.plans).toEqual(["Standard", "Pro"]);
  const price = COMPARE.monday.rows.find((x) => x.label === "A team of 10, a month")!;
  expect(price.them).toBe("$120 on Standard (250 automation actions a month) or $190 on Pro (25,000 automation actions a month)");
  expect(COMPARE.monday.summary).toContain("or $120 on monday.com Standard and $190 on Pro, billed yearly.");
  expect(COMPARE.asana.rows[0].them).toBe("$109.90 on Starter");
});

test("an unknown plan is an error, not a silent wrong price", () => {
  expect(() => planPrices("monday.com", ["Enterprise"])).toThrow(/monday\.com Enterprise/);
});

test("the five rivals are monday.com, Asana, ClickUp, Trello and Notion", () => {
  expect(Object.keys(COMPARE)).toEqual(["monday", "asana", "clickup", "trello", "notion"]);
});

test("the nav, pricing and footer links point at exactly these pages, checked on the comparison's date", () => {
  expect(VS_LINKS.map((v) => v.slug)).toEqual(Object.keys(COMPARE));
  for (const v of VS_LINKS) expect(v.label).toBe(`Tuesday vs ${COMPARE[v.slug].name}`);
  expect(COMPARE_AS_OF).toBe(COMPARISON.asOf);
});

test("each page has the same eight rows, an honest stay paragraph and three steps to move, in plain words", () => {
  for (const r of Object.values(COMPARE)) {
    expect(r.rows.map((x) => x.label)).toEqual(["A team of 10, a month", "AI", "Open source", "Self-hosting", "MCP server", "Formulas and rollups", "My Work and Inbox across accounts", "Import into Tuesday"]);
    expect(r.stay).toMatch(new RegExp(`^Stay on ${r.name.replace(".", "\\.")} if`));
    expect(r.move).toHaveLength(3);
    const all = JSON.stringify(r).toLowerCase();
    for (const w of BANNED_WORDS) expect(all, w).not.toContain(w.toLowerCase());
  }
});

test("every rival has a sourced My Work and Inbox across accounts row", () => {
  for (const [slug, r] of Object.entries(COMPARE)) {
    const row = r.rows.find((x) => x.label === "My Work and Inbox across accounts");
    expect(row, slug).toBeDefined();
    expect(row!.tuesday).toMatch(/^Yes/);
    expect(row!.source).toMatch(/^https:\/\//);
  }
});

test("every rival has a Formulas and rollups row sourced on its own site, with the date it was checked", () => {
  const checked = {
    monday: ["support.monday.com", "1 December 2026"],
    asana: ["help.asana.com", "1 December 2026"],
    clickup: ["help.clickup.com", "1 December 2026"],
    trello: ["support.atlassian.com", "16 December 2026"],
    notion: ["www.notion.com", "16 December 2026"],
  };
  for (const [slug, r] of Object.entries(COMPARE)) {
    const row = r.rows.find((x) => x.label === "Formulas and rollups");
    expect(row, slug).toBeDefined();
    expect(row!.tuesday).toBe("Yes, on every plan: Formula, Rollup over subitems, Created and Last updated");
    const [host, date] = checked[slug as keyof typeof checked];
    expect(new URL(row!.source).host, slug).toBe(host);
    expect(row!.them.endsWith(`(checked ${date})`), slug).toBe(true);
  }
});

/** A rival's rows as { label: [them, source] }, without the price and the import rows, which every page shares. */
const facts = (slug: keyof typeof COMPARE) =>
  Object.fromEntries(COMPARE[slug].rows.filter((r) => !r.label.startsWith("A team") && r.label !== "Import into Tuesday").map((r) => [r.label, [r.them, r.source]]));

test("/vs/trello prices Standard and Premium and says what Trello's own pages say", () => {
  const t = COMPARE.trello;
  expect([t.name, t.title]).toEqual(["Trello", "Tuesday vs Trello: an open-source alternative"]);
  expect(t.plans).toEqual(["Standard", "Premium"]);
  expect(t.rows[0]).toMatchObject({ them: "$50 on Standard or $100 on Premium", source: "https://trello.com/pricing" });
  expect(facts("trello")).toEqual({
    AI: ["Atlassian's AI is included from Standard up.", "https://trello.com/pricing"],
    "Open source": ["Not stated on their site", "https://trello.com/pricing"],
    "Self-hosting": ["No: its pricing page says Trello is cloud-only", "https://trello.com/pricing"],
    "MCP server": ["Yes, hosted, with OAuth. It can't delete permanently.", "https://trello.com/mcp"],
    "Formulas and rollups": ["Not stated. Custom fields are text, number, date, checkbox and dropdown, from Standard up (checked 16 December 2026)", "https://support.atlassian.com/trello/docs/using-custom-fields/"],
    "My Work and Inbox across accounts": ["You switch between accounts, up to 10. A combined view isn't stated.", "https://support.atlassian.com/trello/docs/switching-between-trello-accounts/"],
  });
  expect(t.stay).toBe("Stay on Trello if cards in lists are all you need, or if your work lives in Jira and the rest of Atlassian. It is simpler than Tuesday, and free for up to 10 people.");
  expect(t.move).toEqual([
    "On Trello Premium, export the board to CSV.",
    "Import the file into Tuesday as a new board.",
    "On Free or Standard, connect an agent to Trello's and Tuesday's MCP servers and ask it to copy the board.",
  ]);
  expect(t.moveSource).toBe("https://support.atlassian.com/trello/docs/exporting-data-from-trello/");
});

test("/vs/notion prices Plus and Business and says what Notion's own pages say", () => {
  const n = COMPARE.notion;
  expect([n.name, n.title]).toEqual(["Notion", "Tuesday vs Notion: an open-source alternative"]);
  expect(n.plans).toEqual(["Plus", "Business"]);
  expect(n.rows[0]).toMatchObject({ them: "$100 on Plus or $200 on Business", source: "https://www.notion.com/pricing" });
  expect(facts("notion")).toEqual({
    AI: ["A trial on Plus. Business includes 1,500 standard and 500 select credits a seat a month, and more can be bought.", "https://www.notion.com/pricing"],
    "Open source": ["Not stated on their site", "https://www.notion.com/pricing"],
    "Self-hosting": ["Not stated on their site", "https://www.notion.com/pricing"],
    "MCP server": ["Yes, hosted: search, create and edit pages, and manage databases", "https://developers.notion.com/docs/mcp"],
    "Formulas and rollups": ["Formula, relation and rollup properties in databases; the plan isn't stated (checked 16 December 2026)", "https://www.notion.com/help/formulas"],
    "My Work and Inbox across accounts": ["You switch workspaces, which its help calls completely separate. A combined view isn't stated.", "https://www.notion.com/help/create-delete-and-switch-workspaces"],
  });
  expect(n.stay).toBe("Stay on Notion if your team mostly writes: wikis, notes and long documents are its strength, and its docs do more than Tuesday's.");
  expect(n.move).toEqual([
    "Export the database from Notion: it comes as a CSV file.",
    "Import the file into Tuesday as a new board.",
    "Or connect an agent to Notion's and Tuesday's MCP servers and ask it to copy the database.",
  ]);
  expect(n.moveSource).toBe("https://www.notion.com/help/export-your-content");
});

test("each rival has a description that fits a search result, with the day its prices were checked", () => {
  for (const r of Object.values(COMPARE)) {
    expect(r.description.length, r.slug).toBeLessThanOrEqual(155);
    // Only the prices were checked again on COMPARE_AS_OF, so the date is theirs.
    expect(r.description).toBe(`Tuesday and ${r.name} side by side: price for a team of 10, AI, MCP, open source and import, each with its source. Prices checked ${COMPARE_AS_OF}.`);
  }
});

test("the comparison's prices were checked on 16 December 2026", () => {
  expect(COMPARE_AS_OF).toBe("16 December 2026");
});

test("the trademark line names the rival and says Tuesday isn't affiliated", () => {
  expect(trademarkLine("Asana")).toBe("Asana is a trademark of its owner. Tuesday isn't affiliated with it.");
});
