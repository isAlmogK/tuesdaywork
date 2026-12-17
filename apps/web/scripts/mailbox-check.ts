// Checks the five things Email on items assumes about a real Google mailbox (spec §14).
// Run it yourself, in your own terminal:
//   MAILBOX_ADDRESS=you@company.com MAILBOX_APP_PASSWORD='xxxx xxxx xxxx xxxx' pnpm --filter @tuesday/web mailbox:check
// It sends one email from the mailbox to itself. It prints results only, never the password.
import { randomUUID } from "node:crypto";
import { gmail } from "../src/lib/gmail";

const address = (process.env.MAILBOX_ADDRESS ?? "").trim().toLowerCase();
const password = (process.env.MAILBOX_APP_PASSWORD ?? "").replace(/\s/g, "");
if (!address || !password) {
  console.error("Set MAILBOX_ADDRESS and MAILBOX_APP_PASSWORD.");
  process.exit(1);
}
const creds = { address, password };
const line = (ok: boolean, what: string, detail = "") => console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? `: ${detail}` : ""}`);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  // 1 and 2: the app password signs in over IMAP, and All Mail is visible (open() refuses when it is hidden).
  const reader = await gmail.open(creds);
  line(true, "1. App password signs in over IMAP");
  const state = await reader.state();
  line(true, "2. All Mail is visible over IMAP", `next UID ${state.uidNext}`);

  // 3: Google gives every message a thread id.
  const recent = await reader.list(Math.max(0, state.uidNext - 6), 5);
  line(recent.length === 0 || recent.every((m) => m.threadId && !m.threadId.startsWith("uid-")), "3. Messages carry Google's thread id", `${recent.length} checked`);
  await reader.close();

  // 4: the app password signs in over SMTP.
  await gmail.verifySend(creds);
  line(true, "4. App password signs in over SMTP");

  // 5: Google keeps the Message-ID Tuesday sets (the check finds Google's copy of a sent email by it).
  const messageId = `<${randomUUID()}@${address.split("@")[1]}>`;
  await gmail.send(creds, { from: { address, name: "Tuesday check" }, to: [address], cc: [], subject: `Tuesday mailbox check ${messageId}`, text: "Sent by the Tuesday mailbox check. Safe to delete.", messageId, inReplyTo: null, references: [] });
  await wait(10_000);
  const after = await gmail.open(creds);
  const found = (await after.search(address, 20)).filter((m) => m.subject.includes(messageId));
  await after.close();
  line(found.length > 0 && found.every((m) => m.messageId === messageId), "5. Google keeps the Message-ID on sent mail",
    found.length === 0 ? "the sent email was not found; run again in a minute" : found.every((m) => m.messageId === messageId) ? "" : "Google replaced it: do Step 3 of Task 11");
}

main().catch((err) => {
  line(false, "Stopped", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
