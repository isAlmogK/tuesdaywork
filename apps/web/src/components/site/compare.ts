import { COMPARISON, comparisonRow, PRICING, usd } from "./content";

/**
 * The /vs pages' facts (landing v2, task 15). Each rival fact was read on its company's own page and carries that page
 * as its source (monday.com, Asana and ClickUp on 26 November 2026, their formulas on 1 December; Trello and Notion on
 * 16 December); prices come from COMPARISON, read again on COMPARE_AS_OF, so the page and the pricing table never
 * disagree.
 * Paraphrased, never rated: when a page doesn't say, the row says so. Tuesday's own facts are in its /llms.txt.
 */
export type Rival = {
  slug: "monday" | "asana" | "clickup" | "trello" | "notion";
  name: string;
  /** The plans the page prices, each a row in COMPARISON: monday shows Standard and Pro. */
  plans: readonly string[];
  title: string;
  /** The meta and social description, at most 155 characters; `summary` stays on the page. */
  description: string;
  summary: string;
  rows: { label: string; tuesday: string; them: string; source: string }[];
  stay: string;
  move: string[];
  /** The rival's own page for its export, when the steps rest on what it says (Trello's CSV is Premium only). */
  moveSource?: string;
};

/** The day the rivals' prices were last read (COMPARISON.asOf). Each other fact links to the page it came from. */
export const COMPARE_AS_OF = COMPARISON.asOf;

const TUESDAY_SOURCE = "https://tuesdaywork.com/llms.txt";
/** The day each company's help pages were read for the Formulas and rollups row (after the rest of the first three's table). */
const FORMULAS_CHECKED: Record<Rival["slug"], string> = {
  monday: "1 December 2026",
  asana: "1 December 2026",
  clickup: "1 December 2026",
  trello: "16 December 2026",
  notion: "16 December 2026",
};
const team = PRICING.team;

/** "$110 on Starter", or for monday "$120 on Standard (250 automation actions a month) or $190 on Pro (…)". */
export function planPrices(name: string, plans: readonly string[]) {
  return plans.map((p) => {
    const r = comparisonRow(name, p);
    return `${usd(r.perMonth)} on ${p}${r.cap ? ` (${r.cap})` : ""}`;
  }).join(" or ");
}

/** The rows every page shares, in order; `them` and `source` are the rival's. */
function rows(slug: Rival["slug"], name: string, plans: readonly string[], them: { ai: string; openSource: string; selfHost: string; mcp: string; formulas: string; acrossAccounts: string }, src: { pricing: string; ai: string; mcp: string; selfHost?: string; formulas: string; acrossAccounts: string }) {
  return [
    { label: `A team of ${COMPARISON.teamSize}, a month`, tuesday: usd(team.yearly), them: planPrices(name, plans), source: src.pricing },
    { label: "AI", tuesday: "Bring your own: Claude, Cursor or Codex through MCP. No add-on.", them: them.ai, source: src.ai },
    { label: "Open source", tuesday: "Yes, AGPL", them: them.openSource, source: src.pricing },
    { label: "Self-hosting", tuesday: "Free, every feature", them: them.selfHost, source: src.selfHost ?? src.pricing },
    { label: "MCP server", tuesday: "Built in, with OAuth", them: them.mcp, source: src.mcp },
    { label: "Formulas and rollups", tuesday: "Yes, on every plan: Formula, Rollup over subitems, Created and Last updated", them: `${them.formulas} (checked ${FORMULAS_CHECKED[slug]})`, source: src.formulas },
    { label: "My Work and Inbox across accounts", tuesday: "Yes: one My Work and Inbox for every team you're in", them: them.acrossAccounts, source: src.acrossAccounts },
    { label: "Import into Tuesday", tuesday: "Excel or CSV export, or copy through MCP", them: "—", source: TUESDAY_SOURCE },
  ];
}

const description = (name: string) =>
  `Tuesday and ${name} side by side: price for a team of ${COMPARISON.teamSize}, AI, MCP, open source and import, each with its source. Prices checked ${COMPARE_AS_OF}.`;

/** Under a page that names another company's product. */
export const trademarkLine = (name: string) => `${name} is a trademark of its owner. Tuesday isn't affiliated with it.`;

const summary = (name: string, plans: readonly string[]) => {
  const theirs = plans.map((p, i) => `${usd(comparisonRow(name, p).perMonth)} on ${i === 0 ? `${name} ` : ""}${p}`).join(" and ");
  return `Tuesday is open source, free to self-host and has an MCP server built in, so Claude, Cursor and Codex work on your boards with no AI add-on. A team of ${COMPARISON.teamSize} pays ${usd(team.yearly)} a month on Tuesday Cloud (the same for any team of up to ${team.members}), or ${theirs}, billed yearly.`;
};

const MONDAY_PLANS = ["Standard", "Pro"] as const;
const ASANA_PLANS = ["Starter"] as const;
const CLICKUP_PLANS = ["Business"] as const;
const TRELLO_PLANS = ["Standard", "Premium"] as const;
const NOTION_PLANS = ["Plus", "Business"] as const;

export const COMPARE: Record<Rival["slug"], Rival> = {
  monday: {
    slug: "monday",
    name: "monday.com",
    plans: MONDAY_PLANS,
    title: "Tuesday vs monday.com: an open-source alternative",
    description: description("monday.com"),
    summary: summary("monday.com", MONDAY_PLANS),
    rows: rows(
      "monday",
      "monday.com",
      MONDAY_PLANS,
      {
        ai: "Sidekick and AI agents, paid in AI credits: Standard includes 2,000 a month, and more can be added.",
        openSource: "Not stated on their site",
        selfHost: "Not stated on their site",
        mcp: "Yes, hosted, with OAuth or an API token",
        formulas: "Formula column on Pro and Enterprise, not Standard",
        acrossAccounts: "Not stated on their site",
      },
      { pricing: "https://monday.com/pricing", ai: "https://monday.com/pricing", mcp: "https://developer.monday.com/api-reference/docs/mondaycom-mcp", formulas: "https://support.monday.com/hc/en-us/articles/360001235445-The-Formula-Column", acrossAccounts: "https://monday.com/pricing" },
    ),
    stay: "Stay on monday.com if you need its dashboards, Gantt dependencies, or its 850+ integrations and apps. Tuesday doesn't have those yet.",
    move: [
      "Export each board from monday.com to Excel.",
      "Import the file into Tuesday: its groups and subitems come with it.",
      "Or connect an agent to monday's and Tuesday's MCP servers and ask it to copy the board, with its statuses and values.",
    ],
  },
  asana: {
    slug: "asana",
    name: "Asana",
    plans: ASANA_PLANS,
    title: "Tuesday vs Asana: an open-source alternative",
    description: description("Asana"),
    summary: summary("Asana", ASANA_PLANS),
    rows: rows(
      "asana",
      "Asana",
      ASANA_PLANS,
      {
        ai: "AI Teammates, Asana Dash and AI Studio on paid plans, with a monthly allowance; more AI requests are $0.60 each, pay as you go.",
        openSource: "Not stated on their site",
        selfHost: "No: its pricing page says it doesn't plan to offer an internally hosted version",
        mcp: "Yes, hosted, with OAuth",
        formulas: "Formula fields, with a Rollup function over subtasks, on Advanced and above, not Starter",
        acrossAccounts: "No: My tasks covers one workspace or organization",
      },
      { pricing: "https://asana.com/pricing", ai: "https://asana.com/pricing", mcp: "https://developers.asana.com/docs/integrating-with-asanas-mcp-server", formulas: "https://help.asana.com/s/article/formula-custom-fields?language=en_US", acrossAccounts: "https://forum.asana.com/t/viewing-all-assigned-tasks-across-multiple-workspaces/1704" },
    ),
    stay: "Stay on Asana if you rely on its timeline dependencies, reporting dashboards, free guests or its 100+ integrations. Tuesday doesn't have those yet.",
    move: [
      "Export each project from Asana to CSV.",
      "Import the file into Tuesday as a new board.",
      "Or connect an agent to Asana's and Tuesday's MCP servers and ask it to copy the project.",
    ],
  },
  clickup: {
    slug: "clickup",
    name: "ClickUp",
    plans: CLICKUP_PLANS,
    title: "Tuesday vs ClickUp: an open-source alternative",
    description: description("ClickUp"),
    summary: summary("ClickUp", CLICKUP_PLANS),
    rows: rows(
      "clickup",
      "ClickUp",
      CLICKUP_PLANS,
      {
        ai: "Brain², with 1,500 AI credits a user a month on Business; more credits are $10 per 10,000.",
        openSource: "Not stated on their site",
        selfHost: "Not stated on their site",
        mcp: "Yes, hosted, with OAuth, and daily call limits by plan",
        formulas: "Formula fields on all paid plans, Business included",
        acrossAccounts: "No: tasks and Home cover one Workspace",
      },
      { pricing: "https://clickup.com/pricing", ai: "https://clickup.com/pricing", mcp: "https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server", formulas: "https://help.clickup.com/hc/en-us/articles/6308656424983-Intro-to-Formula-Fields", acrossAccounts: "https://feedback.clickup.com/feature-requests/p/ability-to-see-all-workspace-taskscontent-in-one-place" },
    ),
    stay: "Stay on ClickUp if you use its Gantt dependencies, dashboards, time tracking, whiteboards or chat. Tuesday doesn't have those yet.",
    move: [
      "Export a List or Table view from ClickUp to CSV or Excel.",
      "Import the file into Tuesday as a new board.",
      "Or connect an agent to ClickUp's and Tuesday's MCP servers and ask it to copy the list.",
    ],
  },
  trello: {
    slug: "trello",
    name: "Trello",
    plans: TRELLO_PLANS,
    title: "Tuesday vs Trello: an open-source alternative",
    description: description("Trello"),
    summary: summary("Trello", TRELLO_PLANS),
    rows: rows(
      "trello",
      "Trello",
      TRELLO_PLANS,
      {
        ai: "Atlassian's AI is included from Standard up.",
        openSource: "Not stated on their site",
        selfHost: "No: its pricing page says Trello is cloud-only",
        mcp: "Yes, hosted, with OAuth. It can't delete permanently.",
        formulas: "Not stated. Custom fields are text, number, date, checkbox and dropdown, from Standard up",
        acrossAccounts: "You switch between accounts, up to 10. A combined view isn't stated.",
      },
      { pricing: "https://trello.com/pricing", ai: "https://trello.com/pricing", mcp: "https://trello.com/mcp", formulas: "https://support.atlassian.com/trello/docs/using-custom-fields/", acrossAccounts: "https://support.atlassian.com/trello/docs/switching-between-trello-accounts/" },
    ),
    stay: "Stay on Trello if cards in lists are all you need, or if your work lives in Jira and the rest of Atlassian. It is simpler than Tuesday, and free for up to 10 people.",
    move: [
      "On Trello Premium, export the board to CSV.",
      "Import the file into Tuesday as a new board.",
      "On Free or Standard, connect an agent to Trello's and Tuesday's MCP servers and ask it to copy the board.",
    ],
    moveSource: "https://support.atlassian.com/trello/docs/exporting-data-from-trello/",
  },
  notion: {
    slug: "notion",
    name: "Notion",
    plans: NOTION_PLANS,
    title: "Tuesday vs Notion: an open-source alternative",
    description: description("Notion"),
    summary: summary("Notion", NOTION_PLANS),
    rows: rows(
      "notion",
      "Notion",
      NOTION_PLANS,
      {
        ai: "A trial on Plus. Business includes 1,500 standard and 500 select credits a seat a month, and more can be bought.",
        openSource: "Not stated on their site",
        selfHost: "Not stated on their site",
        mcp: "Yes, hosted: search, create and edit pages, and manage databases",
        formulas: "Formula, relation and rollup properties in databases; the plan isn't stated",
        acrossAccounts: "You switch workspaces, which its help calls completely separate. A combined view isn't stated.",
      },
      { pricing: "https://www.notion.com/pricing", ai: "https://www.notion.com/pricing", mcp: "https://developers.notion.com/docs/mcp", formulas: "https://www.notion.com/help/formulas", acrossAccounts: "https://www.notion.com/help/create-delete-and-switch-workspaces" },
    ),
    stay: "Stay on Notion if your team mostly writes: wikis, notes and long documents are its strength, and its docs do more than Tuesday's.",
    move: [
      "Export the database from Notion: it comes as a CSV file.",
      "Import the file into Tuesday as a new board.",
      "Or connect an agent to Notion's and Tuesday's MCP servers and ask it to copy the database.",
    ],
    moveSource: "https://www.notion.com/help/export-your-content",
  },
};

/** The rival a /vs/<slug> URL names, or undefined. */
export const rivalBySlug = (slug: string): Rival | undefined => (Object.hasOwn(COMPARE, slug) ? COMPARE[slug as Rival["slug"]] : undefined);
