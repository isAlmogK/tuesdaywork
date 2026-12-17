import { CASE_STUDY } from "./case-study";
import { COMPANY } from "./company";
import { CONTACT, PRICING, SECTIONS } from "./content";

/**
 * The About page (/about): who makes Tuesday and why, what people can count on, and the maker's two other products.
 * The maker's own words are short and first person; the facts about them are the ones on almog.io. Promises are only
 * ones another page already makes, and each links to it. The company's details are in the footer, as on every page.
 */
const { signature, signatureUrl, role } = SECTIONS.founder;

export const ABOUT = {
  path: "/about",
  metaTitle: "About Tuesday: who makes it, and why",
  description: `Tuesday is made by ${signature} and run by ${COMPANY.name} in ${COMPANY.country}. Why it exists, what you can count on, and how to reach us.`,
  breadcrumb: "About",
  title: "Who makes Tuesday, and why",
  answer: `Tuesday is work management and a sales CRM in one, and it is open source. ${signature} makes it, and ${COMPANY.name}, a company in ${COMPANY.country}, runs it.`,
  /** The product itself, under the answer: the board, cropped after its first group. */
  boardAlt: "A Tuesday board called Launch: eleven items this week with their owner, status, due date, priority, budget and tags.",
  why: {
    title: "Why I built it",
    paragraphs: [
      "I've run teams on monday.com, Asana and ClickUp. A board of coloured statuses is still the clearest way I know to see what a team is doing. But the bill grew with every person, and the AI cost extra on top.",
      "I wanted the board without the rest: fast, calm, and open to the AI I already use. So Tuesday has one price per team, and Claude, Cursor or Codex work on the same boards you do.",
      "I've built software for 15 years, as an engineer and a founder. I also do search and rescue with a dog called Echo.",
    ],
    signature, signatureUrl, role,
    pictureAlt: "An item's Activity tab in Tuesday: changes made by people, and one made through an AI agent, each with an Undo button.",
    caption: "People and AI change the same item. Tuesday shows who did what, with Undo.",
  },
  promises: {
    label: "Our promises",
    title: "What you can count on",
    group: "True today",
    heads: { item: "Promise", detail: "What it means", status: "Status" },
    status: "Done",
    rows: [
      { title: "One price for the team", detail: `The ${PRICING.team.name} plan covers up to ${PRICING.team.members} members. Adding someone within that costs nothing more.`, href: "/pricing" },
      { title: "Every plan has every feature", detail: "Bigger plans are for bigger teams. Nothing is held back from the small ones.", href: "/pricing" },
      { title: "No AI credits to buy", detail: "You connect the AI you already have.", href: "/mcp-server" },
      { title: "Run it yourself, free", detail: "Put it on your own server, with every feature.", href: "/self-hosted" },
      { title: "Your data is yours", detail: "We don't sell personal data, show ads, or train AI models on what you put into Tuesday.", href: "/privacy" },
    ],
  },
  company: {
    label: "Also made by me",
    title: CASE_STUDY.section.title,
    about: CASE_STUDY.about,
    body: "It's my other company. Its sales, marketing and engineering run in one Tuesday team, so I use what I ask you to pay for.",
    storiesTitle: "What runs on Tuesday there",
    stories: CASE_STUDY.stories.map((s) => ({ title: s.title, workspace: s.workspace })),
    story: "demo",
    href: CASE_STUDY.path,
    link: CASE_STUDY.section.link,
    site: CASE_STUDY.site,
    siteLink: CASE_STUDY.page.siteLink,
  },
  pagetrail: {
    label: "Also made by me",
    title: SECTIONS.pagetrail.title,
    body: SECTIONS.pagetrail.intro,
    url: SECTIONS.pagetrail.url,
    link: SECTIONS.pagetrail.link,
  },
  cta: { title: CONTACT.title, body: "Ask anything. We read every message and reply by email, usually within one working day.", link: "Send a message", href: "/contact" },
} as const;
