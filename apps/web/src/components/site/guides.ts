import type { Metadata } from "next";
import { COMPARE } from "./compare";
import { type BoxItemId, FAQ, META, PRICING, SECTIONS, usd } from "./content";
import type { ShotName } from "./shot";

/**
 * The answer pages (search pages plan, task 3): each answers one question people and AI assistants ask, in two
 * sentences first, then the facts, a short FAQ and links to its neighbours. GuidePage (guide-page.tsx) draws them.
 * Every number is PRICING's; every claim about the app was checked against the code and docs/architecture.md.
 */
export type GuideSlug = "pricing" | "self-hosted" | "mcp-server" | "sales-email" | "open-source-monday-alternative";
export type GuideSection = {
  title: string;
  body?: string;
  points?: readonly string[];
  steps?: readonly string[];
  /** Commands, shown as they are typed. */
  code?: string;
  shot?: { name: ShotName; alt: string };
};
export type Guide = {
  slug: GuideSlug;
  /** The <title>, at most 60 characters. */
  metaTitle: string;
  /** At most 155. */
  description: string;
  /** The H1. */
  title: string;
  /** Two sentences that answer the question on their own: what a search result or an assistant quotes. */
  answer: string;
  sections: readonly GuideSection[];
  faq: readonly { q: string; a: string }[];
  /** Two or three neighbours, as paths in PAGES. */
  related: readonly { href: string; label: string }[];
  /** A product the page names, for the trademark line at its foot. */
  trademark?: string;
};

const { team, growth, business, trialDays, readableDaysAfterLapse } = PRICING;

/** A landing-page FAQ entry, by its question: the same words on both pages. */
const faq = (q: string) => {
  const f = FAQ.find((x) => x.q === q);
  if (!f) throw new Error(`No FAQ entry "${q}"`);
  return f;
};

/** What's in the box's screenshot description for one item: the same alt text wherever the screen appears. */
const boxAlt = (id: BoxItemId) => {
  const alt = SECTIONS.box.groups.flatMap((g) => g.items).find((i) => i.id === id)?.alt;
  if (!alt) throw new Error(`No alt text for ${id}`);
  return alt;
};
const boxText = (id: BoxItemId) => SECTIONS.box.groups.flatMap((g) => g.items).find((i) => i.id === id)!.text;

const [labelled, becomeItems, answerFromItem] = SECTIONS.sales.steps;

export const GUIDES: Record<GuideSlug, Guide> = {
  pricing: {
    slug: "pricing",
    metaTitle: `Tuesday pricing: flat per team, from ${usd(team.yearly)} a month`,
    description: `Tuesday Cloud is ${usd(team.yearly)}, ${usd(growth.yearly)} or ${usd(business.yearly)} a month per team, billed yearly, with every feature on every plan and a ${trialDays}-day trial with no card. Self-hosting is free.`,
    title: "One price for the whole team",
    answer: `Tuesday Cloud costs ${usd(team.yearly)} a month for up to ${team.members} members, ${usd(growth.yearly)} for up to ${growth.members} and ${usd(business.yearly)} with no limit, billed yearly. Every plan has every feature, and self-hosting is free.`,
    sections: [
      {
        title: "How the trial works",
        points: [
          `Every team starts with a ${trialDays}-day trial of every feature. No card needed.`,
          "Owners and admins get an email 3 days and 1 day before it ends.",
          "When it ends, the team is locked until an admin chooses a plan.",
          "Nothing is deleted without warning: a locked team's data is kept for 90 days, with emails 14 days and 1 day before it goes.",
          `If a paid plan ends, everything keeps working for 14 days, then the team can still be read for ${readableDaysAfterLapse} days.`,
        ],
      },
      {
        title: "What you don't pay for",
        points: [
          "Seats: each plan has room for a number of members, and adding someone costs nothing until you outgrow it.",
          "AI credits: Claude, Cursor and Codex connect on the plans you already have, and Tuesday's own AI features use your team's Anthropic key.",
          "The MCP server: it is on every plan.",
        ],
      },
    ],
    faq: [
      faq("What does the cloud cost?"),
      faq("What counts as a member?"),
      { q: "How do I pay?", a: "For now we send an invoice. An admin asks for one on the Plan page in the app, billed monthly or yearly." },
    ],
    related: [
      { href: "/self-hosted", label: "Run Tuesday on your own server, for free" },
      { href: "/vs/monday", label: "Tuesday vs monday.com" },
      { href: "/mcp-server", label: "Tuesday's MCP server" },
    ],
  },

  "self-hosted": {
    slug: "self-hosted",
    metaTitle: "Self-hosted project management, free and open source",
    description: "Run Tuesday on your own server for free: open source under AGPL, with every feature and no member limit. It needs Node.js 22 or later and Postgres.",
    title: "Run Tuesday on your own server",
    answer: "Tuesday is open source under AGPL and free to self-host, with every feature and no member limit. It needs Node.js 22 or later and a Postgres database.",
    sections: [
      {
        title: "What you need",
        points: [
          "A server that runs Node.js 22 or later, with pnpm.",
          "A Postgres database: your own, or a hosted one such as Neon, which Tuesday Cloud runs on. Tuesday is tested on Postgres 17, and its database user may create roles.",
          "An SMTP account, so Tuesday can email sign-in links and invitations.",
          "Optional: a secret key in TUESDAY_SECRET_KEY, which turns on the AI features and sales email.",
        ],
      },
      {
        title: "How it goes",
        body: "The repository has the full guide. In short:",
        steps: [
          "Get the code from GitHub.",
          "Create a Postgres database for Tuesday.",
          "Copy .env.example to .env and fill it in: the database's address, your public address, a secret and your SMTP account. The file explains each setting.",
          "Run the migrations.",
          "Build the app and start it.",
        ],
        code: "git clone https://github.com/isAlmogK/tuesdaywork.git tuesday\ncd tuesday\npnpm install\nDATABASE_URL=<your database> pnpm --filter @tuesday/core db:migrate\npnpm --filter @tuesday/web build\npnpm --filter @tuesday/web start",
      },
      {
        title: "What stays yours",
        points: [
          "Your data, in your own Postgres database.",
          "Your files, in a folder on your server or in your own S3-compatible bucket.",
          "Row-level security in Postgres keeps each team's data apart, as it does on Tuesday Cloud.",
          "No plan limits and no lock: TUESDAY_PLANS is off unless you turn it on, so there are no trials and nothing locks.",
        ],
      },
      {
        title: "When the cloud is easier",
        points: [
          "Nothing to install, run or update.",
          "Backups, handled.",
          "Email that arrives: sign-in links, invitations and notifications go out for you.",
          "Help moving from monday.com, and support from the people who build it.",
        ],
      },
    ],
    faq: [
      { q: "Is there a Docker image?", a: "Docker Compose starts Postgres today. An image for the app is next." },
      faq("Is it really open source?"),
      faq("Can I self-host and move to the cloud later, or back?"),
    ],
    related: [
      { href: "/pricing", label: "Tuesday Cloud pricing" },
      { href: "/mcp-server", label: "Tuesday's MCP server" },
      { href: "/open-source-monday-alternative", label: "An open-source alternative to monday.com" },
    ],
  },

  "mcp-server": {
    slug: "mcp-server",
    metaTitle: "Project management with an MCP server built in",
    description: "Tuesday has an MCP server built in: Claude, Cursor, VS Code and Codex read and change your boards with your own permissions. No AI add-on to buy.",
    title: "Let Claude work on your boards",
    answer: "Tuesday has an MCP server built in, so Claude, Cursor, VS Code and Codex can read and change your boards with your own permissions. There is no AI add-on to buy: you use the AI you already pay for.",
    sections: [
      {
        title: "What an agent can do",
        points: [
          "Read your boards, items and docs, and add and update items.",
          "Set up automations: it reads the board, says the rule back to you as one sentence and saves it once you agree.",
          "Copy a board from monday.com, even a large one in parts.",
          "Write your standup, or go through a board and suggest owners, statuses and dates where they are missing or stuck.",
          "Nearly everything you can do in Tuesday is a tool it can use.",
        ],
      },
      {
        title: "How to connect",
        steps: [
          "In Tuesday, open Settings → Connected apps and pick your app: Claude, Claude Code, Cursor, VS Code, Codex or any other MCP app.",
          "Follow its steps with Tuesday's address, https://tuesdaywork.com/mcp. In Claude it is a custom connector, under Customize → Connectors.",
          "Sign in to Tuesday and approve. The app now works on your boards as you.",
        ],
        shot: { name: "connect", alt: boxAlt("connect-ai") },
      },
      {
        title: "What keeps it safe",
        points: [
          "It signs in with OAuth, or with a personal token you create in Settings.",
          "It acts as you, with your permissions, and can do nothing you can't.",
          "It asks you before anything destructive, and before changing more than 20 items at once.",
          "Every change it makes is in the activity log, with undo.",
          "You can disconnect it any time in Settings → Connected apps.",
        ],
      },
    ],
    faq: [
      { q: "Which apps can connect?", a: "Claude (web, desktop and mobile), Claude Code, Cursor, VS Code and Codex each have a guide in Settings → Connected apps. Any other app that speaks MCP connects with the same address." },
      { q: "Does it cost more?", a: "No. The MCP server is on every plan, and on a self-hosted server. The AI runs on the plan you already have with Claude, Cursor or Codex." },
      { q: "Can I undo what an agent did?", a: "Yes. Each change it makes is in the item's activity, marked \"through an AI agent\", with Undo." },
      { q: "Does it reach all my teams?", a: "Yes, when it connects with OAuth: one connection works in every team you're in. A personal token works in one team." },
    ],
    related: [
      { href: "/pricing", label: "Tuesday Cloud pricing" },
      { href: "/self-hosted", label: "Run Tuesday on your own server, for free" },
      { href: "/sales-email", label: "Sort sales replies into leads" },
    ],
  },

  "sales-email": {
    slug: "sales-email",
    metaTitle: "Sort sales replies into leads on a board",
    description: "Connect the Google mailbox you send outreach from. Tuesday labels each reply, turns interested people into items, and you answer from the item.",
    title: "Every reply to your outreach, read and sorted",
    answer: "Connect the Google mailbox you send from, and Tuesday labels each reply, says why, and turns the interested ones into items on your board. You answer from the item, as the mailbox they wrote to.",
    sections: [
      { title: labelled!.title, body: labelled!.body, shot: { name: "replies", alt: boxAlt("replies") } },
      { title: becomeItems!.title, body: becomeItems!.body, shot: { name: "lead-rule", alt: boxAlt("lead-rules") } },
      { title: answerFromItem!.title, body: answerFromItem!.body, shot: { name: "reply-thread", alt: boxAlt("email-on-items") } },
      { title: "A summary each morning", body: boxText("reply-summary"), shot: { name: "reply-summary", alt: boxAlt("reply-summary") } },
      {
        title: "What you need",
        points: [
          "A Google Workspace mailbox, the one you send outreach from, connected with an app password.",
          "Your team's Anthropic key in Settings, for the labels. Without one, each reply is kept and marked Needs a look.",
          "Instantly is optional: connect it and a new lead's company and campaign can fill in from it.",
        ],
      },
    ],
    faq: [
      faq("Does Tuesday send cold email?"),
      { q: "Which mailboxes work?", a: "Google Workspace mailboxes. Tuesday reads them with an app password and sends replies through Google, as the mailbox. A team can connect several, and one mailbox can work with several boards." },
      { q: "Who can read the mail?", a: "Everyone on your team: the emails sit on the board's items and in the Inbox's Replies tab. Tuesday keeps only mail to or from people on the mailbox's boards, and replies to mail it sent; the rest of the mailbox isn't stored. Only admins connect or disconnect a mailbox." },
    ],
    related: [
      { href: "/mcp-server", label: "Tuesday's MCP server" },
      { href: "/pricing", label: "Tuesday Cloud pricing" },
      { href: "/open-source-monday-alternative", label: "An open-source alternative to monday.com" },
    ],
  },

  "open-source-monday-alternative": {
    slug: "open-source-monday-alternative",
    metaTitle: "An open-source alternative to monday.com",
    description: `Tuesday has the boards, statuses and automations monday.com users know, open source under AGPL. Self-host it free, or ${usd(team.yearly)} a month for up to ${team.members}.`,
    title: "An open-source alternative to monday.com",
    answer: `Tuesday is an open-source work-management app with the boards, statuses and automations monday.com users know. Host it yourself for free, or pay ${usd(team.yearly)} a month for a team of up to ${team.members}.`,
    sections: [
      {
        title: "What feels the same",
        points: [
          "Boards of groups and items, with coloured statuses, owners and dates.",
          "Subitems, and kanban, calendar and timeline views.",
          `${SECTIONS.columns.title}, formulas and rollups among them.`,
          "Automations you fill in as a sentence: when Status changes to Done, move the item.",
          "Forms that create items, My Work and an Inbox.",
        ],
      },
      {
        title: "What is different",
        points: [
          `A flat price per team, ${usd(team.yearly)} a month for up to ${team.members} members, not a price per seat.`,
          "Open source under AGPL, and free to self-host.",
          "An MCP server built in, so Claude, Cursor and Codex work on your boards.",
          "No AI credits: agents run on the AI plan you already have.",
        ],
      },
      { title: "What monday.com has that Tuesday doesn't", body: COMPARE.monday.stay },
      { title: "Move a board across", steps: COMPARE.monday.move },
    ],
    faq: [
      faq("Does it have formulas and rollups, like monday?"),
      faq("Can I import from monday.com?"),
      { q: "Can I add guests?", a: "Not yet. Free guest and viewer roles are coming soon. Today everyone on a team is a member who can edit." },
    ],
    related: [
      { href: "/vs/monday", label: "Tuesday vs monday.com, fact by fact" },
      { href: "/self-hosted", label: "Run Tuesday on your own server, for free" },
      { href: "/pricing", label: "Tuesday Cloud pricing" },
    ],
    trademark: "monday.com",
  },
};

/** A page's metadata: its own title, description and canonical address, for search and for sharing. */
export function guideMetadata(g: Guide): Metadata {
  const url = `${META.origin}/${g.slug}`;
  return {
    title: { absolute: g.metaTitle },
    description: g.description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Tuesday", title: g.metaTitle, description: g.description, url },
    twitter: { card: "summary_large_image", title: g.metaTitle, description: g.description },
  };
}
