import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { member, organization, user } from "../db/schema/auth.ts";
import { teamPlans } from "../db/schema/plans.ts";
import type { Mailer } from "../mail/mail.ts";
import { TuesdayError, invalid, notFound, rateLimited, unavailable } from "../runtime/errors.ts";
import { BILLING, PLAN_IDS, PLAN_NAMES, type PlanId } from "./plans.ts";

/**
 * Asking for an invoice. Not an action, so a locked team can
 * use it: owner connection, with the caller's role read from member here. It emails the server's owner
 * (TUESDAY_CONTACT_EMAIL) and turns nothing on.
 */
export interface InvoiceRequest { plan: PlanId; billing: "yearly" | "monthly"; company: string; address: string; country: string; vat?: string; note?: string }

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const field = (max: number) => z.string().trim().min(1).max(max);
const optional = (max: number) => z.string().trim().max(max).optional().transform((v) => v || undefined);
const schema = z.object({
  plan: z.enum(PLAN_IDS),
  billing: z.enum(BILLING),
  company: field(200),
  address: field(500),
  country: field(100),
  vat: optional(50),
  note: optional(2000),
});

const isLead = (role: string) => role.split(",").map((r) => r.trim()).some((r) => r === "owner" || r === "admin");
const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
/** Multi-line text as a quote: every line starts with ">", so none of it reads as part of the email. */
const quoted = (text: string) => text.split(/\r\n|[\r\n\u2028\u2029]/).map((line) => `> ${line}`.trimEnd());
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** The last day paid for, for plan:activate's --until: a year or a month from `start`, less a day (clamped to the month's end). */
function lastPaidDay(start: Date, billing: InvoiceRequest["billing"]): string {
  const y = start.getUTCFullYear(), m = start.getUTCMonth() + (billing === "yearly" ? 12 : 1), d = start.getUTCDate();
  const monthEnd = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return isoDay(new Date(Date.UTC(y, m, Math.min(d, monthEnd)) - DAY_MS));
}

/**
 * Emails an invoice request for the caller's team. Owners and admins only (read from member, never the caller's word),
 * one request an hour per team (invoice_requested_at), plain text with the exact plan:activate command. No mailer or
 * address: unavailable.
 */
export async function requestInvoice(
  deps: { db: Db; mail?: Mailer; appUrl?: string; to?: string; now?: () => Date },
  caller: { accountId: string; userId: string },
  input: unknown,
): Promise<{ requestedAt: string }> {
  const { db } = deps;
  const now = deps.now?.() ?? new Date();
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalid("Check the invoice details: plan, billing, company, address and country are needed.", { issues: parsed.error.issues.map((i) => i.path.join(".")) });
  const req = parsed.data;

  const [me] = await db.select({ role: member.role, name: user.name, email: user.email, team: organization.name })
    .from(member).innerJoin(user, eq(user.id, member.userId)).innerJoin(organization, eq(organization.id, member.organizationId))
    .where(and(eq(member.organizationId, caller.accountId), eq(member.userId, caller.userId)));
  if (!me) throw notFound("Team");
  if (!isLead(me.role)) throw new TuesdayError("forbidden", "Only an owner or admin can ask for an invoice.");
  const mail = deps.mail, to = deps.to?.trim();
  if (!mail || !to) throw unavailable("Email isn't set up on this server");

  // Claim the hour: the row's last request time moves to now only if it's over an hour old.
  const claim = await db.transaction(async (tx) => {
    const [row] = await tx.select({ requestedAt: teamPlans.invoiceRequestedAt, status: teamPlans.status, paidUntil: teamPlans.paidUntil })
      .from(teamPlans).where(eq(teamPlans.accountId, caller.accountId)).for("update");
    // A team with no plan record (it counts as locked) can still ask; there is nothing to record the time on.
    if (!row) return { previous: null, paidUntil: null, recorded: false };
    if (row.requestedAt && now.getTime() - row.requestedAt.getTime() < HOUR_MS) {
      throw rateLimited("An invoice was asked for in the last hour. We'll email it within one working day.");
    }
    await tx.update(teamPlans).set({ invoiceRequestedAt: now }).where(eq(teamPlans.accountId, caller.accountId));
    return { previous: row.requestedAt, paidUntil: row.status === "active" ? row.paidUntil : null, recorded: true };
  });

  // A renewal runs on from the end of what's paid; a new plan from today.
  const start = claim.paidUntil && claim.paidUntil.getTime() > now.getTime() ? claim.paidUntil : now;
  const until = lastPaidDay(start, req.billing);
  const team = oneLine(me.team) || caller.accountId;
  const text = [
    `${me.name} (${me.email}) asked for an invoice for ${team}.`,
    [
      `Team: ${team}`,
      `Team id: ${caller.accountId}`,
      `Plan: ${PLAN_NAMES[req.plan]} (${req.plan})`,
      `Billing: ${req.billing}`,
      ...(deps.appUrl ? [`Server: ${deps.appUrl}`] : []),
    ].join("\n"),
    `When it's paid, turn the plan on (--until is the last day paid for; change it if the invoice covers other dates):\npnpm --filter @tuesday/core plan:activate -- --team ${caller.accountId} --plan ${req.plan} --until ${until} --billing ${req.billing}`,
    // Last, and marked, so nothing in it can pass for the command above.
    [
      "What they typed:",
      `> Company: ${oneLine(req.company)}`,
      "> Address:", ...quoted(req.address),
      `> Country: ${oneLine(req.country)}`,
      `> VAT number: ${req.vat ? oneLine(req.vat) : "none"}`,
      ...(req.note ? ["> Note:", ...quoted(req.note)] : []),
    ].join("\n"),
  ].join("\n\n");
  try {
    await mail.send({ to, subject: `Invoice request: ${team}`.slice(0, 250), text });
  } catch (err) {
    console.error(`[tuesday] invoice request for team ${caller.accountId} couldn't be sent`, err);
    if (claim.recorded) {
      await db.update(teamPlans).set({ invoiceRequestedAt: claim.previous })
        .where(and(eq(teamPlans.accountId, caller.accountId), eq(teamPlans.invoiceRequestedAt, now)));
    }
    throw unavailable("The request couldn't be sent. Try again in a few minutes.");
  }
  return { requestedAt: now.toISOString() };
}
