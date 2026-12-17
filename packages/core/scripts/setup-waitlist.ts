/**
 * Builds the landing page's waiting list in one team: pnpm --filter @tuesday/core waitlist:setup --account <team id> --user <user id>
 * Needs DATABASE_URL and TUESDAY_CONTACT_EMAIL (the address people write to to be removed). Safe to run again.
 */
import { parseArgs } from "node:util";
import { and, eq } from "drizzle-orm";
import { createDb } from "../src/db/client.ts";
import { member } from "../src/db/schema/auth.ts";
import { createEventBus } from "../src/runtime/events.ts";
import { roleFromMemberRole, runAction } from "../src/runtime/run.ts";
import type { Actor } from "../src/runtime/types.ts";
import { setupWaitlist, type WaitlistCall } from "../src/waitlist/setup.ts";

try {
  process.loadEnvFile("../../.env");
} catch {
  // No root .env: the environment has to carry the settings.
}

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

// pnpm passes the "--" from `pnpm waitlist:setup -- --account …` through to the script: drop it.
const { values } = parseArgs({ args: process.argv.slice(2).filter((a) => a !== "--"), options: { account: { type: "string" }, user: { type: "string" } } });
const accountId = values.account ?? fail("Pass --account <team id> and --user <user id>.");
const userId = values.user ?? fail("Pass --account <team id> and --user <user id>.");
const url = process.env.DATABASE_URL ?? fail("Set DATABASE_URL.");
const contactEmail = process.env.TUESDAY_CONTACT_EMAIL ?? fail("Set TUESDAY_CONTACT_EMAIL (the address people write to to be removed).");

const db = createDb(url);
try {
  // member is Better Auth's table (no row-level security): filter by the team explicitly.
  const [row] = await db.select({ role: member.role }).from(member)
    .where(and(eq(member.organizationId, accountId), eq(member.userId, userId)));
  if (!row) fail("That user isn't a member of that team.");
  const actor: Actor = { userId, role: roleFromMemberRole(row!.role), via: "cli" };
  const bus = createEventBus();
  const call: WaitlistCall = (name, input) => runAction({ db, bus }, { name, input, accountId, actor }) as never;
  const s = await setupWaitlist(call, { contactEmail });
  const state = (made: boolean) => (made ? "created" : "found");
  console.log(`Waiting list board: ${s.boardId}`);
  console.log(`Form token: ${s.token}`);
  console.log(`Set TUESDAY_WAITLIST_FORM=${s.token}`);
  console.log(`Rules: confirmation ${s.rules.confirmation}, stamp Joined ${s.rules.joined}, day 3 ${s.rules.day3}, day 10 ${s.rules.day10}`);
  console.log(`Board ${state(s.created.board)}, form ${state(s.created.form)}, ${s.created.rules} of 4 rules created.`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
