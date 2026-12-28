import type { ColumnType } from "@tuesday/core";
import { CASE_STUDY_PATH } from "@/lib/site-paths";
import { COMPANY_LINE } from "./company";

/** Every word, price and number on the site, in one place (spec L3). The page, JSON-LD and metadata read it. */

/** "$23.40", "$39". */
export const usd = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;

/**
 * Flat per team, no per-member charge, and no Free plan: the trial and self-hosting take its place (owner, 2026-12-16).
 * `members` null is no limit; the app's limits are PLAN_MEMBERS in packages/core/src/plans.
 */
export const PRICING = {
  team: { name: "Team", yearly: 39, monthly: 47, members: 15, mailboxes: 2 },
  growth: { name: "Growth", yearly: 79, monthly: 95, members: 50, mailboxes: 5 },
  business: { name: "Business", yearly: 149, monthly: 179, members: null, mailboxes: 15 },
  /** A month, for each mailbox over the plan's. */
  extraMailbox: 10,
  enterpriseFrom: 499,
  trialDays: 14,
  /** The Founding 100: the first 100 teams pay the founding price for their first `lockMonths` months (owner, 2026-11-26). */
  founding: { teams: 100, yearly: 23.4, prepayTwoYears: 499, lockMonths: 24 },
  readableDaysAfterLapse: 90,
} as const;

/** How much yearly billing saves on Team against monthly, in whole percent: 17 for $39 against $47. */
export const savePercent = ({ yearly, monthly }: { yearly: number; monthly: number }) => Math.round((1 - yearly / monthly) * 100);

/**
 * The single source for rival prices: the pricing table, the founder's note and the /vs pages read it. A rival can have
 * more than one row (monday shows Standard and Pro); `cap` is a short sub-line under the plan. A `vsOnly` row is priced
 * on its /vs page but left out of the pricing table, so the table doesn't grow.
 */
export const COMPARISON: {
  asOf: string;
  teamSize: number;
  title: string;
  note: string;
  /** From how many members Team costs less than the cheapest paid plan of each tool, and the prices that show it. */
  claim: { fromMembers: number; asOf: string; text: string; cheapest: readonly { name: string; plan: string; perSeat: number }[] };
  rows: readonly { name: string; plan: string; perMonth: number; cap?: string; vsOnly?: true }[];
} = {
  asOf: "16 December 2026",
  /** Rivals charge by the seat, so the comparison prices a team of this size; Tuesday's Team is the same at any size. */
  teamSize: 10,
  title: "What a team of 10 pays a month, billed yearly",
  note: "List prices in US dollars on 16 December 2026, seats × price. monday (monday.com/pricing) sells seats in fixed bundles, and AI on monday uses monthly credits.",
  claim: {
    fromMembers: 8,
    asOf: "16 December 2026",
    text: "From 8 members up, Tuesday costs less than the cheapest paid plan of every per-seat tool we compared: monday.com, Asana, Notion, ClickUp, Trello, Smartsheet, Airtable, Linear and Plane. Their list prices, billed yearly, on 16 December 2026.",
    // US dollars, billed yearly, read 2026-12-16 on each tool's own pricing page. monday.com/pricing shows local currency
    // (the same figures in euros), so monday's dollars are from monday.com/blog/updates/how-much-does-monday-com-cost/;
    // Notion's are from its pricing page with USD chosen.
    cheapest: [
      { name: "monday.com", plan: "Basic", perSeat: 9 },
      { name: "Asana", plan: "Starter", perSeat: 10.99 },
      { name: "Notion", plan: "Plus", perSeat: 10 },
      { name: "ClickUp", plan: "Core", perSeat: 9 },
      { name: "Trello", plan: "Standard", perSeat: 5 },
      { name: "Smartsheet", plan: "Pro", perSeat: 9 },
      { name: "Airtable", plan: "Team", perSeat: 20 },
      { name: "Linear", plan: "Basic", perSeat: 10 },
      { name: "Plane", plan: "Pro", perSeat: 6 },
    ],
  },
  // Ten seats at each plan's US dollar price a seat, billed yearly, read 2026-12-16: monday.com Standard $12 and Pro $19
  // (monday.com/blog/updates/how-much-does-monday-com-cost/), Asana Starter $10.99, Notion Plus $10 and Business $20,
  // ClickUp Business $17, Trello Standard $5 and Premium $10.
  rows: [
    { name: "Tuesday", plan: "Team", perMonth: 39 },
    { name: "monday.com", plan: "Standard", perMonth: 120, cap: "250 automation actions a month" },
    { name: "monday.com", plan: "Pro", perMonth: 190, cap: "25,000 automation actions a month" },
    { name: "Asana", plan: "Starter", perMonth: 109.9 },
    { name: "Notion", plan: "Plus", perMonth: 100 },
    { name: "ClickUp", plan: "Business", perMonth: 170 },
    { name: "Notion", plan: "Business", perMonth: 200, vsOnly: true },
    { name: "Trello", plan: "Standard", perMonth: 50, vsOnly: true },
    { name: "Trello", plan: "Premium", perMonth: 100, vsOnly: true },
  ],
} as const;

/** The pricing section's table: every row but the ones only a /vs page prices. */
export const PRICING_TABLE = COMPARISON.rows.filter((r) => !r.vsOnly);

/** The site's one offer: /sign-up, which starts the trial. */
export const SIGN_UP = {
  cta: "Start your free trial",
  href: "/sign-up",
  note: `${PRICING.trialDays} days with every feature. No card needed.`,
} as const;

const { team, growth, business } = PRICING;
/** "2 Google mailboxes for sales email". */
const mailboxes = (n: number) => `${n} Google mailboxes for sales email`;
/** One rival plan's row in COMPARISON, by company and plan. */
export const comparisonRow = (name: string, plan: string) => {
  const row = COMPARISON.rows.find((r) => r.name === name && r.plan === plan);
  if (!row) throw new Error(`No comparison row for ${name} ${plan}`);
  return row;
};

export const BANNED_WORDS = ["AI-first", "people and agents", "seamless", "unlock", "supercharge"] as const;

export const META = {
  title: "Tuesday: open-source monday.com alternative with MCP built in",
  description: `Work management and a sales CRM in one. Claude, Cursor and Codex work on it through MCP. Open source (AGPL), free to self-host, or ${usd(team.yearly)} a month per team.`,
  /** The canonical origin: sitemap, robots, JSON-LD and the page's canonical link read it. */
  origin: "https://tuesdaywork.com",
  canonical: "https://tuesdaywork.com/",
} as const;

/** The project on GitHub (its issues are Help's fallback on a self-hosted server). */
export const GITHUB_URL = "https://github.com/isAlmogK/tuesdaywork";

export const HERO = {
  eyebrow: "Open-source alternative to monday.com, Asana and ClickUp",
  title: "Work management and a sales CRM in one, with the AI you already use.",
  sub: `Boards, automations, forms and docs, plus a sales pipeline that turns email replies into leads. Claude, Cursor and Codex connect through MCP and do real work on your boards, with no AI add-on to buy. Free to self-host, or ${usd(team.yearly)} a month for a team of up to ${team.members}.`,
  proof: "Open source (AGPL) · Free to self-host · Import from monday.com",
  code: { label: "Code on GitHub", href: GITHUB_URL },
  pricing: "See pricing",
  demoLabel: "A Launch board in Tuesday. Claude adds five launch tasks with owners and dates, and their statuses fill in.",
} as const;

/** The items of "What's in the box": each shows its screen (box-features.tsx). Calendar shows a coded demo. */
export type BoxItemId =
  | "boards" | "kanban" | "subitems" | "formulas" | "item-panel" | "calendar"
  | "my-work" | "inbox" | "email-notifications" | "workspace"
  | "automations" | "rules" | "runs"
  | "replies" | "email-on-items" | "lead-rules" | "reply-summary" | "mailbox-boards"
  | "form-builder" | "public-forms"
  | "docs" | "files" | "file-viewer"
  | "connect-ai" | "import" | "activity";
export type BoxItem = {
  id: BoxItemId;
  term: string;
  text: string;
  /** The screenshot's alt text. Calendar has none: its stage is a coded demo with its own description. */
  alt?: string;
  /** Built before the cloud opens: the item shows "Coming at launch". */
  atLaunch?: true;
};
export type BoxGroup = { name: string; color: "blue" | "gray" | "purple" | "cyan" | "teal" | "indigo" | "pink"; items: readonly BoxItem[] };

/** The sales screens' alt text, for the box's Sales email group (the Sales section plays coded demos instead). */
const SALES_ALT = {
  replies: "The Inbox's Replies tab on Needs you: five replies to Maya's outreach, labelled Hot, Hot, Question, Referral and Not now, each with its reason, the person's company and the Sales pipeline board.",
  replyThread: "Juniper Bakehouse open from the Sales pipeline board, on its Emails tab: Dana Reyes's email labelled Hot, asking for pricing for 3 locations, and under it a reply box from maya@lumenstudio.test with Maya's signature.",
  leadRule: "The rule New lead from a cold email reply: when an email arrives from someone not on this board, and only if AI reads it as Engaged, create an item in New replies with Follow up, Owner and Status, add a subitem with the Email, and notify Maya Okafor.",
  replySummary: "Maya's Inbox: the Replies summary on top, Sales pipeline's 10 replies counted by label with the reasons people said no, then a Hot email on Juniper Bakehouse and a new lead a rule made for Brightlane Dental.",
  mailboxBoards: "Settings, Email, editing the mailbox maya@lumenstudio.test: it works with the Launch and Sales pipeline boards, and new people go to Sales pipeline.",
} as const;

/** Where the site links to /contact from: the contact form's hidden Source question takes only these. */
export const CONTACT_SOURCES = ["footer", "pricing", "faq"] as const;
export type ContactSource = (typeof CONTACT_SOURCES)[number];
export const contactLink = (source: ContactSource) => `/contact?source=${source}`;

/** /contact: the form on the owner's board, or the address alone when there is no form. */
export const CONTACT = {
  title: "Talk to us",
  line: "Ask about plans, moving from monday.com or hosting Tuesday yourself.",
  /** Before the address: beside the form, and alone when there is no form. */
  orWriteTo: "Or write to",
  writeTo: "Write to",
  send: "Send message",
  sent: "Thanks. We read every message and reply by email, usually within one working day.",
  meta: {
    title: "Contact: Tuesday",
    description: "Ask about Tuesday's plans, moving from monday.com or hosting it yourself. We reply by email.",
  },
} as const;

/** /privacy, /terms and /dpa: their titles and descriptions. */
export const LEGAL = {
  privacy: { title: "Privacy: Tuesday", description: "What Tuesday collects, why, where it is kept, who else handles it and how to have it removed." },
  terms: { title: "Terms: Tuesday", description: "The terms for using Tuesday Cloud: trial, plans, your data, customer logos and how to leave." },
  dpa: {
    title: "Data processing agreement: Tuesday",
    description: "How Tuesday handles the personal data teams put into it, our security measures and the companies that help us.",
  },
} as const;

/** Under the plans, once a place: the landing page's Pricing, /pricing and the plan screen (Information Society Services Act § 4). */
export const PRICES_TAX_NOTE = "Prices are in US dollars, excluding VAT.";

/** Section ids double as the nav's anchors. */
export const NAV = {
  home: "Tuesday home",
  links: [
    { label: "Agents", href: "#agents" },
    { label: "Product", href: "#product" },
    { label: "Pricing", href: "#pricing" },
    { label: "Self-host", href: "#self-host" },
  ],
  /** Pages of their own, not anchors: kept out of links. The FAQ is in the footer. */
  caseStudy: { label: "Case study", href: CASE_STUDY_PATH },
  compare: "Compare",
  contact: { label: "Contact", href: "/contact" },
  github: { label: "GitHub", href: GITHUB_URL },
  signIn: "Sign in",
  menu: "Menu",
  label: "Main",
} as const;

/** The comparison pages, linked from the nav's Compare menu, under the pricing comparison and in the footer. */
export const VS_LINKS = [
  { slug: "monday", label: "Tuesday vs monday.com" },
  { slug: "asana", label: "Tuesday vs Asana" },
  { slug: "clickup", label: "Tuesday vs ClickUp" },
  { slug: "trello", label: "Tuesday vs Trello" },
  { slug: "notion", label: "Tuesday vs Notion" },
] as const;

export const SECTIONS = {
  agents: {
    label: "Agents",
    title: "Your AI does real work here.",
    lines: [
      "Claude, Cursor and Codex connect with one link, through MCP with OAuth or a personal token.",
      "They read boards, add and update items, and set up automations, with your permissions.",
      "Every change an agent makes is in the activity log, with undo.",
    ],
    llms: "What agents read first: llms.txt",
    /** The clients Settings → Connected apps has guides for. Text names, no logos. */
    worksWith: { label: "Works with", names: ["Claude", "Claude Code", "Cursor", "VS Code", "Codex"] },
  },
  inAppAgent: {
    label: "Built in",
    title: "Or ask the agent inside Tuesday.",
    body: "Add your team's Anthropic key in Settings and chat with an agent that knows your boards. It plans the week, updates items and tidies groups, and every change goes in the activity log with undo.",
    badge: "Coming soon",
  },
  sales: {
    label: "Sales",
    title: "Every reply to your outreach, read and sorted.",
    intro: "Connect the Google mailbox you send from. Tuesday reads each reply, tells you which ones need you, and turns the interested ones into items on your board.",
    /** The step tabs' list name and the arrows' labels. */
    slider: { label: "Sales steps", previous: "Previous step", next: "Next step" },
    /** Each step plays a coded demo in the slider (sales-slider.tsx); `alt` describes it for screen readers. */
    steps: [
      {
        title: "Replies, labelled",
        body: "Hot, a question, not now, not interested, out of office: each reply gets a label and the reason for it. The ones that need you are on top.",
        alt: "Maya's Replies list. Four replies to her outreach arrive one after another, and each gets a label and its reason: Sara Lind is Out of office, Lena Park asks a Question, Paul Grant is Not interested and Dana Reyes is Hot, asking for pricing for 3 locations. Then Dana and Lena, who need an answer, move to the top.",
      },
      {
        title: "Interested people become items",
        body: "A rule creates the item and the contact, fills in the company and campaign from Instantly or your own lookup, and tells the owner.",
        alt: "Omar Haddad's Hot reply, asking for a call on Thursday, beside the Sales pipeline board. The rule reads: when an email arrives from someone not on this board, and only if AI reads it as Engaged, create an item in New replies and notify Maya Okafor. A Brightlane Dental row appears in New replies and fills in Omar's name, his email, the Clinics campaign, the status New reply and Maya as owner, and Maya is notified.",
      },
      {
        title: "Answer from the item",
        body: "The thread sits on the item, next to your team's notes. Reply from there, as the mailbox they wrote to.",
        alt: "Juniper Bakehouse open on its Emails tab, with Dana Reyes's email labelled Hot asking for pricing for 3 locations. Maya types a reply in the reply box, presses Send reply, and the reply joins the thread marked as sent from maya@lumenstudio.test.",
      },
    ],
    smallPrint: "Works with Google Workspace mailboxes. AI labels use your team's Anthropic key. Instantly is optional.",
  },
  box: {
    label: "Product",
    title: "What's in the box",
    atLaunch: "Coming at launch",
    /** The group switcher above the features: its tab list's name and the arrows' labels. */
    switcher: { label: "Feature groups", previous: "Previous group", next: "Next group" },
    groups: [
      {
        name: "Plan", color: "blue",
        items: [
          { id: "boards", term: "Boards", text: "Rows are the work, columns are what you track, colour is where it stands.", alt: "The Launch board as a table: This week's items with their owners, coloured statuses, due dates, priorities, budgets and tags, then the Next up group." },
          { id: "kanban", term: "Kanban", text: "The same items as cards in lanes, one lane per status.", alt: "The Content calendar board as a kanban: cards in Idea, Writing, In review and Scheduled lanes, each with its owner and publish date." },
          { id: "subitems", term: "Subitems", text: "Steps under an item, each with its own owner, status and date.", alt: "Two Launch items opened on their subitems: Fix notebook sync conflicts has three steps, each with its own owner, status and due date." },
          { id: "formulas", term: "Formulas and rollups", text: "Formulas work out a value from the item's columns; rollups sum up its subitems.", alt: "The Launch board's last two columns: Steps due spans the dates of each item's subitems, and Days left says Overdue, Due today or how many days are left. Two items are open on their subitems." },
          { id: "item-panel", term: "The item panel", text: "Every value, file and subitem of an item, with its updates.", alt: "The item panel for Fix notebook sync conflicts: its owner, Stuck status, due date, a log file and three subitems, above an update from Theo that mentions Maya." },
          { id: "calendar", term: "Calendar and Timeline", text: "Any Date or Timeline column as a month, and Timeline columns as a Gantt chart." },
        ],
      },
      {
        name: "Stay on top", color: "gray",
        items: [
          { id: "my-work", term: "My Work", text: "Everything due across your boards and teams, from Focus to Later.", alt: "My Work across two teams: items due on the Launch, Content calendar, Sales pipeline and Website boards, with the second team's tagged, in Focus and the date sections below it." },
          { id: "inbox", term: "Inbox", text: "Mentions, new assignments and comments on your items.", alt: "Maya's Inbox: the Replies summary, a Hot email and a new lead from a rule, then two mentions, two comments on her items and a new assignment, each with its board and time." },
          { id: "email-notifications", term: "Email notifications", text: "Mentions, assignments and comments by email, 10 minutes later if you haven't read them.", alt: "Settings, Preferences: Email me when someone mentions me, I'm assigned an item, or someone comments on my item, each switched on, for Lumen Studio." },
          { id: "workspace", term: "Workspace overview", text: "Every board in a workspace, what needs attention and what changed.", alt: "The Studio workspace page: 27% done with 2 overdue and 2 stuck, the two items that need attention, its boards with their status bars, the Launch folder and recent activity." },
        ],
      },
      {
        name: "Automate", color: "purple",
        items: [
          { id: "automations", term: "Automations center", text: "Every rule on a board, who made it and when it last ran.", alt: "The Launch board's Automations center: three rules written as sentences, who made each one and when it last ran." },
          { id: "rules", term: "Rules as sentences", text: "Fill in a sentence: when Status changes to Done, move the item.", alt: "The rule builder: When a column changes, Status, changes to Done, then move the item to a group, Done. Below it, the rule read back as one sentence." },
          { id: "runs", term: "Run history", text: "Each run with its item, what it did and whether it worked.", alt: "Run history for the rule Finished work moves to Done: three runs that succeeded, each with the item it moved." },
        ],
      },
      {
        name: "Sales email", color: "cyan",
        items: [
          { id: "replies", term: "Replies", text: "Every reply to your outreach in one list, with a label and a reason.", alt: SALES_ALT.replies },
          { id: "email-on-items", term: "Email on items", text: "Threads on the item, next to its updates. Write and reply from there.", alt: SALES_ALT.replyThread },
          { id: "lead-rules", term: "Leads from replies", text: "A rule turns an interested reply into an item with its contact.", alt: SALES_ALT.leadRule },
          { id: "reply-summary", term: "Daily summary", text: "Each morning: yesterday's replies by label, and why people said no.", alt: SALES_ALT.replySummary },
          { id: "mailbox-boards", term: "One mailbox, several boards", text: "Tick the boards a mailbox works with. Set once.", alt: SALES_ALT.mailboxBoards },
        ],
      },
      {
        name: "Collect", color: "teal",
        items: [
          { id: "form-builder", term: "Form builder", text: "Each question fills a column; set the colours and the thank-you.", alt: "The form builder for Beta feedback: four questions in order, each filling a column on the Launch board, with Edit, Design and Settings tabs." },
          { id: "public-forms", term: "Public forms", text: "A link anyone can fill in. Every answer becomes an item.", alt: "The public Beta feedback form, part filled in: what happened, more detail, and High picked for how much it gets in the way." },
        ],
      },
      {
        name: "Docs and files", color: "indigo",
        items: [
          { id: "docs", term: "Docs", text: "Markdown docs in folders, with links to items that show their status.", alt: "The Field Notes 2.0 launch plan, a doc in the Launch folder, with links to Launch items that show their statuses." },
          { id: "files", term: "Files on items and updates", text: "Drop files on an item or an update, or paste a screenshot. Images show a preview.", alt: "The press kit item's Files tab: a page mock posted in an update, a press release draft and a logo pack from its Files cell, and two screenshots with previews." },
          { id: "file-viewer", term: "File viewer", text: "Open PDFs, CSV files, Markdown and images without downloading them. Edit a Markdown file and save it in place.", alt: "press-release-draft.md open in the file viewer over the Launch board: its headings, a list and a table, with Edit and Download at the top." },
        ],
      },
      {
        name: "Connect", color: "pink",
        items: [
          { id: "connect-ai", term: "Connected apps", text: "A guide in Settings for Claude, Claude Code, Cursor, VS Code and Codex.", alt: "Settings, Connected apps: Tuesday's MCP URL and the steps to add Tuesday to Claude as a custom connector." },
          { id: "import", term: "Import", text: "A board from Excel or CSV, or copied from monday.com by an agent, even a large one in parts.", alt: "Import in Settings: upload an Excel or CSV file to make a new board, or copy a board from monday.com through MCP." },
          { id: "activity", term: "Activity log with undo", text: "Who changed each item, and how: in Tuesday, by a rule or by an agent. With Undo.", alt: "The Activity tab of Finalize pricing page copy: Sam changed its status and priority, Maya changed its due date through an AI agent, each with Undo." },
        ],
      },
    ] as readonly BoxGroup[],
  },
  columns: {
    label: "Columns",
    title: "25 column types",
    /** In the app's order; the names are the app's (columns/meta.ts). content.test.ts checks them against core. */
    types: [
      { type: "status", name: "Status" },
      { type: "priority", name: "Priority" },
      { type: "dropdown", name: "Dropdown" },
      { type: "tags", name: "Tags" },
      { type: "text", name: "Text" },
      { type: "long_text", name: "Long text" },
      { type: "link", name: "Link" },
      { type: "email", name: "Email" },
      { type: "phone", name: "Phone" },
      { type: "numbers", name: "Numbers" },
      { type: "rating", name: "Rating" },
      { type: "progress", name: "Progress" },
      { type: "date", name: "Date" },
      { type: "timeline", name: "Timeline" },
      { type: "people", name: "People" },
      { type: "checkbox", name: "Checkbox" },
      { type: "item_id", name: "Item ID" },
      { type: "files", name: "Files" },
      { type: "doc", name: "Doc" },
      { type: "location", name: "Location" },
      { type: "rollup", name: "Rollup" },
      { type: "formula", name: "Formula" },
      { type: "created", name: "Created" },
      { type: "last_updated", name: "Last updated" },
      { type: "goal", name: "Goal" },
    ] as readonly { type: ColumnType; name: string }[],
  },
  next: {
    label: "What's next",
    title: "Coming next",
    badge: "Coming soon",
    items: [
      { title: "Free guest and viewer roles", body: "Share boards with clients and stakeholders without paying for seats." },
    ],
  },
  pricing: {
    label: "Pricing",
    title: "Pricing",
    lede: "Every feature on every plan. No per-seat pricing. No AI add-on: you bring your own Anthropic key.",
    billing: "Billing",
    yearly: `Yearly · save ${savePercent(team)}%`,
    monthly: "Monthly",
    perMonth: "a month",
    billedYearly: "a month, billed yearly",
    billedMonthly: "a month, billed monthly",
    included: "Included",
    selfHostFree: "Free",
    selfHost: {
      name: "Self-host",
      blurb: "Your server, every feature",
      billed: "No account, no card",
      included: ["No member limit", "Open source under AGPL", "Node.js and Postgres on your own server"],
      cta: "Read the self-host guide",
      href: "/self-hosted",
    },
    team: {
      badge: "Recommended",
      usually: `Usually ${usd(team.yearly)}, now`,
      billedFounding: `a month for the first ${PRICING.founding.teams} teams, billed yearly`,
      lockFor: `The founding price for your first ${PRICING.founding.lockMonths} months. Or prepay two years for ${usd(PRICING.founding.prepayTwoYears)}.`,
      foundingYearly: `The founding price, ${usd(PRICING.founding.yearly)} a month, is for yearly billing.`,
      included: [`Up to ${team.members} members, with no per-seat charge`, "Every feature, with the MCP server", mailboxes(team.mailboxes), "Help moving from monday.com"],
    },
    growth: {
      blurb: `For teams of more than ${team.members}.`,
      included: [`Up to ${growth.members} members, with no per-seat charge`, "Every feature, with the MCP server", mailboxes(growth.mailboxes), "Help moving from monday.com"],
    },
    business: {
      blurb: "For the whole company, whatever its size.",
      included: ["No limit on members", "Every feature, with the MCP server", mailboxes(business.mailboxes), "Help moving from monday.com"],
    },
    trial: `Starts with a ${PRICING.trialDays}-day trial. No card needed.`,
    enterprise: `Need higher limits or a signed contract? Enterprise starts at ${usd(PRICING.enterpriseFrom)} a month.`,
    enterpriseLink: "Contact us",
    /** What each plan has room for in a month (pricing spec S2). Tuesday measures it and writes to a team that stays over. */
    fairUse: {
      title: "Fair use, by plan",
      intro: "Use by people in the app is never limited. These are for what runs on its own, and nothing stops when you pass one: we write to you first.",
      limit: "A month",
      rows: [
        { label: "Emails sent by Tuesday", values: ["10,000", "25,000", "50,000"] },
        { label: "Automation runs", values: ["50,000", "150,000", "300,000"] },
        { label: "API and MCP calls", values: ["500,000", "1,000,000", "2,000,000"] },
        { label: "File storage, in total", values: ["50 GB", "100 GB", "250 GB"] },
      ],
      extra: `An extra mailbox is ${usd(PRICING.extraMailbox)} a month. Free guest and viewer roles are coming soon.`,
    },
    compareProduct: "Product",
    comparePrice: "A month",
  },
  hosting: {
    label: "Self-host or cloud",
    title: "Self-host it, or let us run it",
    selfHost: {
      name: "Self-host",
      price: "Free",
      lines: [
        "Open source under AGPL",
        "Every feature, with no limits",
        "Runs on your own server, with Node.js and Postgres",
        "Your data stays where you put it",
      ],
    },
    cloud: {
      name: "Tuesday Cloud",
      price: `From ${usd(team.yearly)} a month for up to ${team.members} members`,
      lines: [
        "Nothing to install or run",
        "Backups, handled",
        "Email that arrives, and automations that run every minute",
        "The Claude connector at a fixed address",
        "Updates the day they ship",
        "Help moving from monday.com",
        "Support from the people who build it",
      ],
    },
    data: {
      title: "Your data",
      lines: [
        "Row-level security in Postgres keeps each team's data apart from every other team's.",
        "On Tuesday Cloud, the database is in the United States (AWS us-east-1) and uploaded files are on Cloudflare R2. When you self-host, it all lives on your own server.",
        "Export everything from Settings as one zip: boards as CSV, docs as Markdown, your files, and all records as JSON.",
        "Open source under AGPL, so you can read the code that handles your data.",
        "Move to your own server any time: both run the same code on Postgres, so your data moves as a database copy.",
      ],
    },
    leave: `Leave any time, with everything: one download holds your boards, docs, files and records. If you stop paying, your data stays readable for ${PRICING.readableDaysAfterLapse} days.`,
  },
  move: {
    label: "Move from monday",
    title: "Bring your boards with you.",
    steps: [
      { title: "Export or copy", body: "Export a board from monday.com to Excel, or ask an agent connected to both monday's and Tuesday's MCP servers to copy it." },
      { title: "Import", body: "Import the file into Tuesday, with its groups, statuses, subitems and values." },
      { title: "Invite the team", body: "Invite your team by email from Settings, and work on the same boards." },
    ],
  },
  // The owner's to rewrite: first person, in their own words. Facts here match COMPARISON and PRICING.
  faq: { label: "FAQ", title: "Questions", more: { before: "Another question?", link: "Contact us" } },
  founder: {
    title: "Why I built this",
    paragraphs: [
      "I've run teams on monday.com, and on Asana and ClickUp before it. A board of coloured statuses is still the clearest way I know to see what a team is doing. The tools around it went the wrong way.",
      "They charge by the seat, sold in bundles, so one more person can cost you a block of seats. The screens keep filling with AI assistants and features nobody on my team asked for. And the AI comes with credits: you pay again, every month, on top of the seats you already bought.",
      "I wanted something new: a board that stays fast and calm, and one that connects to every other tool I use through the AI I already pay for. monday added an MCP server, but it couldn't do the work I needed from it.",
      `So I built Tuesday. The board you know, open source, with an MCP server at its core, so Claude, Cursor or Codex can read and change your work as easily as you can. No AI credits, no seats to count. A team of up to ${team.members} pays ${usd(team.yearly)} a month, or nothing if you host it yourself. We run our own work on it.`,
    ],
    signature: "Almog Koren",
    signatureUrl: "https://almog.io",
    role: "Founder of Tuesday",
    more: { label: "More about Tuesday", href: "/about" },
    /** The animation beside the note (founder-demo.tsx). A generic old tool: it never names a real product. */
    demo: {
      label: "An old tool's board, crowded with an assistant, a what's-new panel and an upgrade offer. Its seat count climbs from 10 to 15 and its AI credits run down. The panels close and it becomes a calm Tuesday board, Claude connects, and Write the launch post changes to Done.",
      oldName: "Old tool",
      newName: "Tuesday",
      board: "Launch",
      seats: "Seats",
      credits: "AI credits",
      ai: "AI",
      panels: [
        { title: "AI assistant", body: "Try asking me anything" },
        { title: "What's new", body: "12 features you didn't ask for" },
        { title: "Upgrade", body: "Add 5 more seats" },
      ],
      claude: "Claude",
      connected: "Connected",
      rows: [
        { name: "Write the launch post", status: "In Progress" },
        { name: "Fix notebook sync conflicts", status: "Stuck" },
        { name: "Press kit: screenshots", status: "Done" },
        { name: "Book the webinar", status: "To Do" },
      ],
      addItem: "+ Add item",
    },
  },
  /** The owner's other product (pagetrail.app). What isn't built yet (the connection, the bundle) sits under `next`. */
  pagetrail: {
    label: "Also made by Almog Koren",
    title: "Send the proposal. Know who read it.",
    intro: "Pagetrail shares a deck, a proposal or a data room with one link, and shows you who opened it, which pages they read and for how long.",
    together: "Pagetrail and Tuesday both have an MCP server, so one chat with Claude can check who read your proposal and add the follow-up to your board.",
    link: "See Pagetrail",
    url: "https://pagetrail.app",
    next: {
      badge: "Coming soon",
      items: [
        { title: "Reads on the item", body: "See on a lead's item when they open your proposal, and what they read." },
        { title: "One plan for both", body: "Tuesday and Pagetrail together, at a lower price than the two apart." },
      ],
    },
    /** The picture beside the text: an invented visit, then the item Claude adds. */
    picture: {
      alt: "A Pagetrail report for the document Website proposal: Dana Reyes read 5 of 5 pages and spent the longest, 2 minutes 10 seconds, on Pricing. Under it, the item Claude added in Tuesday: Call Dana about pricing, with the status In Progress.",
      document: "Website proposal",
      reader: "Dana Reyes",
      read: "Read 5 of 5 pages",
      pages: [
        { name: "Cover", seconds: 8 },
        { name: "The plan", seconds: 45 },
        { name: "Timeline", seconds: 32 },
        { name: "Pricing", seconds: 130 },
        { name: "Next steps", seconds: 21 },
      ],
      added: "Claude added this in Tuesday",
      item: "Call Dana about pricing",
      status: "In Progress",
    },
  },
  finalCall: {
    title: "Be one of the first 100 teams.",
    body: `The first ${PRICING.founding.teams} teams to choose a plan get ${team.name} at the founding price, ${usd(PRICING.founding.yearly)} a month billed yearly, for their first ${PRICING.founding.lockMonths} months.`,
  },
  footer: {
    tagline: "Open-source work management that your AI can use too.",
    /** A person makes it; the company that runs it is in the copyright line and the legal pages. */
    madeBy: { before: "Made by", name: "Almog Koren", url: "https://almog.io" },
    githubUrl: GITHUB_URL,
    groups: [
      // The answer pages are pages; Agents, Features and FAQ are the landing page's sections.
      {
        title: "Product",
        links: [
          { label: "Agents", href: "/#agents" },
          { label: "Features", href: "/#product" },
          { label: "Pricing", href: "/pricing" },
          { label: "Self-host", href: "/self-hosted" },
          { label: "MCP server", href: "/mcp-server" },
          { label: "Sales email", href: "/sales-email" },
          { label: "FAQ", href: "/#faq" },
        ],
      },
      { title: "Compare", links: VS_LINKS.map((v) => ({ label: v.label.replace("Tuesday ", ""), href: `/vs/${v.slug}` })) },
      {
        title: "More",
        links: [
          { label: "About", href: "/about" },
          { label: "GitHub", href: GITHUB_URL },
          { label: "Docs for agents", href: "/llms.txt" },
          { label: "Pagetrail", href: "https://pagetrail.app" },
          { label: "Contact", href: contactLink("footer") },
          { label: "Sign in", href: "/sign-in" },
        ],
      },
    ],
    legal: [{ label: "Privacy", href: "/privacy" }, { label: "Terms", href: "/terms" }, { label: "Data processing", href: "/dpa" }],
    /** The company's name, registry code and address (company.ts), as the law asks a website to show them. */
    copyright: `© 2026 ${COMPANY_LINE}`,
    licence: "Open source under AGPL",
  },
} as const;

/** Eleven questions, in the spec's order (L3 item 10), with the several-teams question after the AI key one, formulas after import and cold email after formulas. Plain answers that match what is built. */
export const FAQ: { q: string; a: string }[] = [
  {
    q: "Is it really open source?",
    a: "Yes. Tuesday is licensed under AGPL-3.0: you can read the code, run it and change it. If you offer a changed version to others as a service, the licence asks you to share those changes. The code is on GitHub.",
  },
  {
    q: "What does the cloud cost?",
    a: `${team.name} is ${usd(team.yearly)} a month for up to ${team.members} members, ${growth.name} is ${usd(growth.yearly)} for up to ${growth.members}, and ${business.name} is ${usd(business.yearly)} with no limit on members, billed yearly. Billed monthly they are ${usd(team.monthly)}, ${usd(growth.monthly)} and ${usd(business.monthly)}. Every plan has every feature and starts with a ${PRICING.trialDays}-day trial, no card. Self-hosting is free.`,
  },
  {
    q: "What counts as a member?",
    a: `Anyone on your team who can edit. ${team.name} has room for ${team.members}, ${growth.name} for ${growth.members}, and ${business.name} has no limit. Free guest and viewer roles are coming soon.`,
  },
  {
    q: "Can I import from monday.com?",
    a: "Yes. Export a board from monday.com to Excel and import the file, or ask an agent connected to both monday's and Tuesday's MCP servers to copy it, with its groups, statuses, subitems and values.",
  },
  {
    q: "Does it have formulas and rollups, like monday?",
    a: "Yes. A Formula column works out a value from the item's other columns, with IF, AND, DAYS, ROUND and more, so monday formulas like IF(AND(...), DAYS(...), \"N/A\") work as written. A Rollup column sums up an item's subitems: totals, averages, counts, or the span of their dates. Created and Last updated columns show the item's real times. All of them are on every plan, and on a self-hosted server.",
  },
  {
    q: "Does Tuesday send cold email?",
    a: "No. Tools like Instantly send the campaign. Tuesday reads the replies from your Google mailbox, labels them, and lets you answer one person at a time from the item.",
  },
  {
    q: "Where is my data?",
    a: "In Postgres. On Tuesday Cloud, the database is in the United States (AWS us-east-1) and uploaded files are on Cloudflare R2. When you self-host, it all lives on your own server.",
  },
  {
    q: "Can I get my data out?",
    a: "Yes. An admin can export everything from Settings as one zip: every board as CSV, every doc as Markdown, uploaded files (up to 1 GB in one download), and all records as JSON. Anyone on the team can export one board to CSV, or one doc to Markdown or PDF. A board's CSV imports back into Tuesday.",
  },
  {
    q: "Do I need an AI key?",
    a: "No. Boards, automations, forms and the MCP server work without one, and Claude connects with your own Claude plan. Focus reasons, the morning brief, Plan my day and quick add use your team's Anthropic key if you add one in Settings; without it they use simple rules. An agent inside Tuesday that uses your team's key is coming soon.",
  },
  {
    q: "I work for more than one company. Do I have to switch?",
    a: "No. My Work and Inbox show every team you're in, each item tagged with its team, and a filter narrows to one team when you want. Boards and settings stay in their own team, and each team's data stays its own.",
  },
  {
    q: "Can I self-host and move to the cloud later, or back?",
    a: "Yes. Both run the same code on Postgres, so your data moves as a database copy, in either direction. We'll help you move.",
  },
  {
    q: "How do I start?",
    a: `Sign up with your email and name your team. You have ${PRICING.trialDays} days with every feature and no card, then you choose a plan to keep going. The first ${PRICING.founding.teams} teams to choose one get ${team.name} at the founding price, ${usd(PRICING.founding.yearly)} a month billed yearly, for their first ${PRICING.founding.lockMonths} months.`,
  },
];
