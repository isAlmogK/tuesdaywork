import { count, eq } from "drizzle-orm";
import { z } from "zod";
import { member } from "../db/schema/auth.ts";
import { mailboxes } from "../db/schema/mail.ts";
import { teamPlans } from "../db/schema/plans.ts";
import { teamAccess } from "../plans/access.ts";
import { BILLING, mailboxLimitFor, memberLimitFor, PLAN_IDS, PLAN_STATUSES } from "../plans/plans.ts";
import { defineAction } from "../runtime/define.ts";

const iso = (date: Date | null | undefined) => date?.toISOString() ?? null;

// tuesday_app may select only its own team_plans row (drizzle/0053_team_plans_rls.sql); nothing here writes it.

export const planGet = defineAction({
  name: "plan.get",
  description: "The team's plan: whether it is on a trial, paid or locked, the dates, and how many members and connected mailboxes it has " +
    "against its limits (null: no limit). A self-hosted server has no plans: state is full and status is null.",
  input: z.object({}),
  output: z.object({
    state: z.enum(["full", "grace", "read_only", "locked"]),
    /** Null: the team has no plan record. */
    status: z.enum(PLAN_STATUSES).nullable(),
    plan: z.enum(PLAN_IDS).nullable(),
    billing: z.enum(BILLING).nullable(),
    trialEndsAt: z.string().nullable(),
    paidUntil: z.string().nullable(),
    endsAt: z.string().nullable(),
    lockedAt: z.string().nullable(),
    deleteAt: z.string().nullable(),
    members: z.number().int(),
    memberLimit: z.number().int().nullable(),
    mailboxes: z.number().int(),
    mailboxLimit: z.number().int().nullable(),
    invoiceRequestedAt: z.string().nullable(),
  }),
  kind: "read",
  role: "member",
  async run(ctx) {
    const [row] = await ctx.tx.select().from(teamPlans).where(ctx.own(teamPlans));
    // The member table is managed by Better Auth and has no row-level security, so filter by account explicitly.
    const [counted] = await ctx.tx.select({ n: count() }).from(member).where(eq(member.organizationId, ctx.accountId));
    const [boxes] = await ctx.tx.select({ n: count() }).from(mailboxes).where(ctx.own(mailboxes));
    const access = teamAccess(row, new Date());
    return {
      // A server without plans (self-hosted) locks nobody.
      state: row || ctx.plans === "cloud" ? access.state : "full",
      status: row?.status ?? null,
      plan: row?.plan ?? null,
      billing: row?.billing ?? null,
      trialEndsAt: iso(row?.trialEndsAt),
      paidUntil: iso(row?.paidUntil),
      endsAt: iso(access.endsAt),
      lockedAt: iso(access.lockedAt),
      deleteAt: iso(access.deleteAt),
      members: counted?.n ?? 0,
      memberLimit: memberLimitFor(row?.status ?? null, row?.plan ?? null, row?.memberLimit ?? null),
      mailboxes: boxes?.n ?? 0,
      mailboxLimit: mailboxLimitFor(row?.status ?? null, row?.plan ?? null, row?.mailboxLimit ?? null),
      invoiceRequestedAt: iso(row?.invoiceRequestedAt),
    };
  },
});
