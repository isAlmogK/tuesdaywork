import { and, count, eq, gt, inArray, isNotNull, lt } from "drizzle-orm";
import {
  type BoardShape, displayValue, EMAIL_LIMIT_REACHED, EMAIL_NOT_SET_UP, fillTemplate, isEmailAddress, MAX_EMAILS_PER_HOUR, type RuleAction,
  TRIAL_EMAIL_LIMIT_REACHED, TRIAL_EMAILS_PER_DAY,
} from "../automation-text.ts";
import type { Db } from "../db/client.ts";
import { member, organization, user } from "../db/schema/auth.ts";
import { emailSends } from "../db/schema/automations.ts";
import { items } from "../db/schema/work.ts";
import type { Mailer } from "../mail/mail.ts";
import { escapeHtml, markdownToHtml, withoutLinks } from "../mail/markdown.ts";
import { trialTeams } from "../plans/store.ts";
import { TuesdayError } from "../runtime/errors.ts";
import { withAccount } from "../runtime/tenant.ts";
import { ownTx } from "./own.ts";

export interface EmailStep {
  accountId: string;
  jobId: string;
  automationId: string;
  boardId: string;
  item: { id: string; name: string } | null;
  shape: BoardShape;
  action: Extract<RuleAction, { type: "send_email" }>;
  appUrl: string;
  now: Date;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The subject, the text and simple HTML, with {item}, {board} and {Column title} filled. Team members get an
 * "Open in Tuesday" link to the item; outside addresses (typed, or from an Email column) get the body alone, since
 * they can't open the board (pass link: false).
 */
export function composeEmail(
  step: Pick<EmailStep, "item" | "shape" | "action" | "appUrl" | "boardId">,
  item: { boardId: string; values: Record<string, unknown> } | null,
  { link: withLink = true }: { link?: boolean } = {},
) {
  const values = item?.values ?? {};
  const columns = Object.fromEntries(step.shape.columns.filter((c) => c.scope === "item").map((c) => [c.title.trim().toLowerCase(), displayValue(c, values[c.id], step.shape)]));
  const vars = { item: step.item?.name ?? "", board: step.shape.name, columns };
  const base = step.appUrl.replace(/\/+$/, "");
  const link = step.item && item ? `${base}/boards/${item.boardId}?item=${step.item.id}` : `${base}/boards/${step.boardId}`;
  const subject = fillTemplate(step.action.subject, vars).replace(/\s+/g, " ").trim().slice(0, 250);
  const body = fillTemplate(step.action.body, vars);
  // The rule's own links stay links; text filled in from the item (a form answer, say) can't add one.
  const html = markdownToHtml(fillTemplate(step.action.body, {
    item: withoutLinks(vars.item), board: withoutLinks(vars.board),
    columns: Object.fromEntries(Object.entries(columns).map(([title, value]) => [title, withoutLinks(value)])),
  }));
  if (!withLink) return { subject, text: body, html };
  return {
    subject,
    text: `${body}\n\nOpen in Tuesday: ${link}`,
    html: `${html}\n<p><a href="${escapeHtml(link)}">Open in Tuesday</a></p>`,
  };
}

/** Who a send_email step emailed: members by user id, and addresses (typed, or read from an Email column). */
export interface EmailSent { userIds: string[]; addresses: string[] }

/**
 * Sends a rule's email, one message per recipient: a member still in the team (a user id, or everyone in a People
 * column), or an address (typed, or the item's Email cell when it holds a valid one). Addresses are deduped ignoring
 * case. A step emails either members or addresses, never both. Members get the "Open in Tuesday" link, addresses
 * don't. Each send is recorded in email_sends: the hourly limit
 * counts them all, and a retry of the same job skips whoever its earlier attempt already emailed. A trial team also has
 * a daily limit on outside addresses, and its emails to them name the team.
 */
export async function sendRuleEmail(db: Db, mail: Mailer | undefined, step: EmailStep): Promise<EmailSent> {
  if (!mail) throw new TuesdayError("invalid", EMAIL_NOT_SET_UP);
  const { accountId, action } = step;
  const plan = await withAccount(db, accountId, async (tx) => {
    const { own } = ownTx(tx, accountId);
    const [row] = step.item
      ? await tx.select({ boardId: items.boardId, values: items.values }).from(items).where(and(own(items), eq(items.id, step.item.id)))
      : [];
    const item = row ? { boardId: row.boardId, values: row.values } : null;
    const column = step.shape.columns.find((c) => c.id === action.to && c.scope === "item" && (c.type === "people" || c.type === "email"));
    const toAddress = column ? column.type === "email" : isEmailAddress(action.to);
    const raw = column ? item?.values[column.id] : action.to;
    const strings = (Array.isArray(raw) ? raw : [raw]).filter((x): x is string => typeof x === "string" && x !== "");
    // An Email cell that isn't a valid address is ignored, like an empty one.
    const addressList = toAddress ? strings.filter(isEmailAddress) : [];
    const wanted = toAddress ? [] : [...new Set(strings)];
    // member and user are Better Auth's tables (no row-level security): filter by the team explicitly.
    const inTeam = wanted.length
      ? await tx.select({ userId: user.id, email: user.email }).from(member).innerJoin(user, eq(user.id, member.userId))
        .where(and(eq(member.organizationId, accountId), inArray(member.userId, wanted)))
      : [];
    const addresses = new Map<string, string>();
    for (const a of addressList) if (!addresses.has(a.toLowerCase())) addresses.set(a.toLowerCase(), a);
    if (inTeam.length === 0 && addresses.size === 0) return { item, members: [], addresses: [] };
    const sends = await tx.select({ userId: emailSends.userId, address: emailSends.address }).from(emailSends)
      .where(and(own(emailSends), eq(emailSends.jobId, step.jobId)));
    const doneUsers = new Set(sends.map((s) => s.userId));
    const doneAddresses = new Set(sends.flatMap((s) => (s.address ? [s.address.toLowerCase()] : [])));
    const members = inTeam.filter((r) => !doneUsers.has(r.userId));
    const toAddresses = [...addresses].filter(([key]) => !doneAddresses.has(key)).map(([, a]) => a);
    await tx.delete(emailSends).where(and(own(emailSends), lt(emailSends.sentAt, new Date(step.now.getTime() - DAY_MS))));
    const [recent] = await tx.select({ n: count() }).from(emailSends)
      .where(and(own(emailSends), gt(emailSends.sentAt, new Date(step.now.getTime() - HOUR_MS))));
    if ((recent?.n ?? 0) + members.length + toAddresses.length > MAX_EMAILS_PER_HOUR) throw new TuesdayError("invalid", EMAIL_LIMIT_REACHED);
    return { item, members, addresses: toAddresses };
  });
  const trials = plan.addresses.length ? await trialTeams(db, accountId) : null;
  if (trials) {
    // Across the creator's trial teams, so through the owner connection.
    const [today] = await db.select({ n: count() }).from(emailSends)
      .where(and(inArray(emailSends.accountId, trials), isNotNull(emailSends.address), gt(emailSends.sentAt, new Date(step.now.getTime() - DAY_MS))));
    if ((today?.n ?? 0) + plan.addresses.length > TRIAL_EMAILS_PER_DAY) throw new TuesdayError("invalid", TRIAL_EMAIL_LIMIT_REACHED);
  }
  // Members get the link to the item; outside addresses get the body alone.
  const memberMessage = composeEmail(step, plan.item);
  const outsideMessage = composeEmail(step, plan.item, { link: false });
  if (trials) {
    const [team] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, accountId));
    const line = `Sent by ${team?.name ?? "a team"} with Tuesday.`;
    outsideMessage.text += `\n\n${line}`;
    outsideMessage.html += `\n<p>${escapeHtml(line)}</p>`;
  }
  const record = (to: { userId: string } | { address: string }) => withAccount(db, accountId, (tx) => tx.insert(emailSends).values({
    accountId, automationId: step.automationId, jobId: step.jobId, ...to, sentAt: step.now,
  }));
  for (const r of plan.members) {
    await mail.send({ to: r.email, ...memberMessage });
    await record({ userId: r.userId });
  }
  for (const address of plan.addresses) {
    await mail.send({ to: address, ...outsideMessage });
    await record({ address });
  }
  return { userIds: plan.members.map((r) => r.userId), addresses: plan.addresses };
}
