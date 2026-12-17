/**
 * The invite-only sign-up access list (TUESDAY_SIGNUP=invite):
 *   pnpm --filter @tuesday/core access:grant -- --email <email> [--note <text>]
 *   pnpm --filter @tuesday/core access:revoke -- --email <email>
 *   pnpm --filter @tuesday/core access:list
 * Needs DATABASE_URL (the production one to change production).
 */
import { parseArgs } from "node:util";
import { grantAccess, listAccess, revokeAccess } from "../src/access/access.ts";
import { createDb } from "../src/db/client.ts";

try {
  process.loadEnvFile("../../.env");
} catch {
  // No root .env: the environment has to carry the settings.
}

const USAGE = "Usage: access:grant -- --email <email> [--note <text>] | access:revoke -- --email <email> | access:list";
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

// pnpm passes the "--" from `pnpm access:grant -- --email …` through to the script: drop it.
const [command, ...rest] = process.argv.slice(2).filter((a) => a !== "--");
const { values } = parseArgs({ args: rest, options: { email: { type: "string" }, note: { type: "string" } } });
const url = process.env.DATABASE_URL ?? fail("Set DATABASE_URL.");

const db = createDb(url);
try {
  if (command === "grant") {
    const email = values.email ?? fail(USAGE);
    const result = await grantAccess(db, email, values.note);
    console.log(`${result === "granted" ? "Granted" : "Updated"} ${email.trim().toLowerCase()}`);
  } else if (command === "revoke") {
    const email = values.email ?? fail(USAGE);
    const removed = await revokeAccess(db, email);
    console.log(removed
      ? `Revoked ${email.trim().toLowerCase()}. An account they already made is not deleted.`
      : `${email.trim().toLowerCase()} wasn't on the list`);
  } else if (command === "list") {
    const rows = await listAccess(db);
    if (rows.length === 0) console.log("The access list is empty.");
    for (const r of rows) console.log([r.email, r.grantedAt.toISOString().slice(0, 10), r.note ?? ""].join("\t").trimEnd());
  } else {
    fail(USAGE);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
