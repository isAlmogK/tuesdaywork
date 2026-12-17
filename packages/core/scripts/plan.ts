/**
 * Tuesday Cloud plans (TUESDAY_PLANS=cloud). Each change takes effect on the team's next request.
 *   pnpm --filter @tuesday/core plan:list
 *   pnpm --filter @tuesday/core plan:activate -- --team <id> --plan <team|growth|business> --until <YYYY-MM-DD>
 *       [--billing yearly|monthly] [--members <n>] [--mailboxes <n>] [--note <text>]
 *   pnpm --filter @tuesday/core plan:extend -- --team <id> --days <n>
 *   pnpm --filter @tuesday/core plan:free -- --team <id>
 * --until is the last day paid for: the team works through that day (UTC). Needs DATABASE_URL (the production one to
 * change production).
 */
import { parseArgs } from "node:util";
import { createDb } from "../src/db/client.ts";
import { BILLING, isPlanId, PLAN_IDS, type Billing } from "../src/plans/plans.ts";
import { activatePlan, extendTrial, listPlans, setFreeForever, type PlanChange, type PlanSnapshot } from "../src/plans/store.ts";

try {
  process.loadEnvFile("../../.env");
} catch {
  // No root .env: the environment has to carry the settings.
}

const USAGE = [
  "Usage: plan:list",
  `  | plan:activate -- --team <id> --plan <${PLAN_IDS.join("|")}> --until <YYYY-MM-DD> [--billing yearly|monthly] [--members <n>] [--mailboxes <n>] [--note <text>]`,
  "  | plan:extend -- --team <id> --days <n>",
  "  | plan:free -- --team <id>",
].join("\n");
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

// pnpm passes the "--" from `pnpm plan:activate -- --team …` through to the script: drop it.
const [command, ...rest] = process.argv.slice(2).filter((a) => a !== "--");
const { values } = parseArgs({
  args: rest,
  options: {
    team: { type: "string" }, plan: { type: "string" }, until: { type: "string" }, billing: { type: "string" },
    members: { type: "string" }, mailboxes: { type: "string" }, note: { type: "string" }, days: { type: "string" },
  },
});

/** The last day paid for, YYYY-MM-DD, becomes the first moment not paid for: the next day at 00:00 UTC. */
function paidUntilFrom(day: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (!date || date.toISOString().slice(0, 10) !== day) return fail(`--until must be a date like 2027-12-31, not "${day}".`);
  return new Date(date.getTime() + 86_400_000);
}

function wholeNumber(flag: string, raw: string): number {
  const n = Number(raw);
  return /^\d+$/.test(raw) && n > 0 ? n : fail(`--${flag} must be a whole number above 0, not "${raw}".`);
}

const stamp = (d: Date) => `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
/** paid_until is the first moment not paid for; people read the last day paid for. */
const lastPaidDay = (d: Date) => new Date(d.getTime() - 1).toISOString().slice(0, 10);

function describe(s: Pick<PlanSnapshot, "status" | "plan" | "billing" | "trialEndsAt" | "paidUntil" | "state">): string {
  if (!s.status) return `no plan record (${s.state})`;
  if (s.status === "free_forever") return `free forever (${s.state})`;
  if (s.status === "trial") return `trial ending ${s.trialEndsAt ? stamp(s.trialEndsAt) : "?"} (${s.state})`;
  const billing = s.billing ? `, ${s.billing}` : "";
  return `${s.plan} paid through ${s.paidUntil ? lastPaidDay(s.paidUntil) : "?"}${billing} (${s.state})`;
}

function printChange(change: PlanChange) {
  console.log(`${change.teamName} (${change.accountId})`);
  console.log(`  before: ${describe(change.before)}`);
  console.log(`  after:  ${describe(change.after)}`);
}

const team = () => values.team ?? fail(USAGE);
const url = process.env.DATABASE_URL ?? fail("Set DATABASE_URL.");

const db = createDb(url);
try {
  if (command === "list") {
    const rows = await listPlans(db);
    if (rows.length === 0) console.log("There are no teams.");
    for (const r of rows) {
      const members = r.memberLimit === null ? `${r.members} members` : `${r.members}/${r.memberLimit} members`;
      const boxes = r.mailboxLimit === null ? `${r.mailboxes} mailboxes` : `${r.mailboxes}/${r.mailboxLimit} mailboxes`;
      console.log([r.accountId, r.teamName, describe(r), members, boxes, r.note ?? ""].join("\t").trimEnd());
    }
  } else if (command === "activate") {
    const accountId = team();
    const plan = values.plan ?? fail(USAGE);
    if (!isPlanId(plan)) fail(`--plan must be one of ${PLAN_IDS.join(", ")}, not "${plan}".`);
    const until = paidUntilFrom(values.until ?? fail(USAGE));
    const billing = values.billing;
    if (billing !== undefined && !BILLING.includes(billing as Billing)) fail(`--billing must be yearly or monthly, not "${billing}".`);
    printChange(await activatePlan(db, {
      accountId, plan: plan as (typeof PLAN_IDS)[number], until,
      ...(billing ? { billing: billing as Billing } : {}),
      ...(values.members ? { memberLimit: wholeNumber("members", values.members) } : {}),
      ...(values.mailboxes ? { mailboxLimit: wholeNumber("mailboxes", values.mailboxes) } : {}),
      ...(values.note !== undefined ? { note: values.note } : {}),
    }));
  } else if (command === "extend") {
    const accountId = team();
    printChange(await extendTrial(db, { accountId, days: wholeNumber("days", values.days ?? fail(USAGE)) }));
  } else if (command === "free") {
    printChange(await setFreeForever(db, { accountId: team() }));
  } else {
    fail(USAGE);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
