import { siteOn } from "@/lib/site-on";
import { ABOUT } from "./about";
import { CASE_STUDY } from "./case-study";
import { COMPARE } from "./compare";
import { META, PRICING, usd } from "./content";
import { GUIDES } from "./guides";

/**
 * The paragraphs at the top of /llms.txt: what Tuesday is, what it costs, and the site's pages that answer questions
 * (and the case study). A self-hosted server (`site` false) says only what Tuesday is.
 */
export function llmsAbout(site = siteOn()): string {
  const { team, growth, business, founding, trialDays } = PRICING;
  const product =
    "Tuesday is an open-source work-management app with a sales CRM, licensed under AGPL-3.0, from Almog Ventures OÜ. It has boards with groups, subitems and 25 column types (formulas and rollups included), table, kanban, calendar and timeline (Gantt) views, automations, public forms, and docs in folders. It keeps files on items and on updates, opens PDFs, CSV files, Markdown and images without a download, lets you edit a Markdown file in place, and emails people about mentions, assignments and comments they haven't read. Each workspace has a page with every board, what needs attention and recent activity. You can import from Excel or CSV, or copy a monday.com board through MCP; agents can import a large board in parts into the same board, and set up automations with the create_automation prompt. An MCP server is built in, so Claude and other agents read and edit boards with the permissions of the person who connected them. A person in several teams sees one My Work and one Inbox across all of them, each item tagged with its team. For sales, a team connects the Google mailbox it sends outreach from: Tuesday labels each reply with AI (with the team's own Anthropic key), a rule turns interested replies into items with their contact, and the email thread sits on the item's timeline, where you answer it. You can self-host it for free on Node.js and Postgres, or use Tuesday Cloud.";
  if (!site) return product;
  return [
    product,
    `Cloud pricing, flat per team with every feature on every plan: Team is ${usd(team.yearly)} a month billed yearly (${usd(team.monthly)} billed monthly) for up to ${team.members} members. ${growth.name} is ${usd(growth.yearly)} (${usd(growth.monthly)} billed monthly) for up to ${growth.members}. ${business.name} is ${usd(business.yearly)} (${usd(business.monthly)} billed monthly) with no limit on members. Every plan starts with a ${trialDays}-day trial, with no card. Sign up at ${META.origin}/sign-up. The first ${founding.teams} teams to choose a plan get Team at ${usd(founding.yearly)} a month billed yearly for their first ${founding.lockMonths} months.`,
    [
      "Pages on the site that answer one question each, the comparisons, a case study and who makes it:",
      ...Object.values(GUIDES).map((g) => `- [${g.metaTitle}](${META.origin}/${g.slug}): ${g.description}`),
      ...Object.values(COMPARE).map((r) => `- [${r.title}](${META.origin}/vs/${r.slug}): ${r.description}`),
      `- [${CASE_STUDY.page.metaTitle}](${META.origin}${CASE_STUDY.path}): ${CASE_STUDY.page.description}`,
      `- [${ABOUT.metaTitle}](${META.origin}${ABOUT.path}): ${ABOUT.description}`,
    ].join("\n"),
  ].join("\n\n");
}
