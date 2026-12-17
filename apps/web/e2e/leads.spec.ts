import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, saveTeamAiKey, signInAsNewUser } from "./helpers";

// The server runs with TUESDAY_E2E=1: mailboxes are lib/test-gmail.ts, Instantly is lib/test-lookup.ts and the AI that labels
// replies is lib/test-ai.ts (it reads the words of a reply). Nothing leaves the machine.
test("engaged replies from people who aren't on the board become leads, by the recipe's rules; a no stays in Replies", async ({ page }) => {
  // The server's worker may check the mailbox just before the messages arrive; the next check is up to 60 seconds later.
  test.setTimeout(180_000);
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Leads Team", workspace: "Sales", board: "Pipeline" });
  const mailbox = `sales-${Date.now()}@studio.test`;

  // Settings → Email: the mailbox, then a sender lookup. A wrong key is refused with the reason.
  await page.goto("/settings/email");
  await page.getByRole("button", { name: "Connect mailbox" }).click();
  const mailboxForm = page.getByRole("dialog");
  await mailboxForm.getByLabel("Email address").fill(mailbox);
  await mailboxForm.getByLabel("Name recipients see").fill("Alex");
  // A team with one board connects to it without a click: its checkbox is already ticked.
  await expect(mailboxForm.getByRole("checkbox", { name: "Pipeline" })).toBeChecked();
  await mailboxForm.getByLabel("App password").fill("test test test test");
  await mailboxForm.getByRole("button", { name: "Connect mailbox" }).click();
  await expect(page.getByRole("list", { name: "Connected mailboxes" }).getByText(mailbox)).toBeVisible();

  await expect(page.getByText("No lookup yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add lookup" }).click();
  const lookupForm = page.getByRole("dialog");
  await lookupForm.getByLabel("API key").fill("wrong");
  await lookupForm.getByRole("button", { name: "Add lookup" }).click();
  await expect(lookupForm.getByRole("alert")).toContainText("Instantly didn't accept the key");
  await lookupForm.getByLabel("API key").fill("test-instantly-key");
  await lookupForm.getByRole("button", { name: "Add lookup" }).click();
  await expect(page.getByRole("list", { name: "Sender lookups" })).toContainText("Instantly");

  // The AI reads each reply, so the team saves a key (any text: the stand-in accepts it).
  await saveTeamAiKey(page);

  // What Instantly knows: Dana is interested, Pat said no. Nobody else is known. The lookup only adds data now; the AI decides.
  const seeded = await page.request.post("/api/test/mailbox", {
    data: { leads: [
      { email: "dana@acme.test", first_name: "Dana", last_name: "Smith", company_name: "Acme Kennels", job_title: "Owner", website: "acme.test", lt_interest_status: 1 },
      { email: "pat@nope.test", first_name: "Pat", last_name: "Lee", company_name: "Nope Inc", lt_interest_status: -1 },
    ] },
  });
  expect(seeded.ok()).toBe(true);

  // The recipe: every choice has a default on a new board (the first lookup, the first group, the signed-in member, 08:00).
  await page.goto(boardUrl);
  await page.getByRole("button", { name: /^Automate/ }).click();
  const center = page.getByRole("dialog", { name: "Automations" });
  await center.getByRole("button", { name: "New rule" }).click();
  await center.getByRole("button", { name: /^Leads from cold email replies/ }).click();
  const setup = page.getByRole("dialog", { name: "Leads from cold email replies" });
  await setup.getByRole("button", { name: "Create rules" }).click();
  const rules = center.getByRole("list", { name: "Rules" });
  await expect(rules.getByText("New lead from a cold email reply")).toBeVisible();
  await expect(rules.getByText("Daily replies summary")).toBeVisible();
  await page.keyboard.press("Escape");

  // The mailbox sent two cold emails; Dana and Pat answer them. A newsletter answers nothing, so Tuesday does not keep it.
  const sent = (to: string, name: string, subject: string, threadId: string) => ({
    address: mailbox, from: { address: mailbox, name: "Alex" }, to: [{ address: to, name }], subject, text: `Hi ${name}, do you keep your K9 records on paper?`, threadId,
  });
  const delivered = await page.request.post("/api/test/mailbox", {
    data: { deliverAll: [
      sent("dana@acme.test", "Dana", "K9 records", "t-dana"),
      { address: mailbox, from: { address: "dana@acme.test", name: "Dana S." }, subject: "Re: K9 records", text: "Sounds good, call me Thursday.", threadId: "t-dana" },
      sent("pat@nope.test", "Pat", "K9 records for Nope", "t-pat"),
      { address: mailbox, from: { address: "pat@nope.test", name: "Pat" }, subject: "Re: K9 records for Nope", text: "Not interested, we already use another tool.", threadId: "t-pat" },
      { address: mailbox, from: { address: "news@letters.test", name: "Weekly Digest" }, subject: "This week", text: "Ten links." },
    ] },
  });
  expect(delivered.ok()).toBe(true);

  // The lead's rule notified once: the AI read Dana's reply as engaged ("call"). If the worker checked the mailbox just before the mail came, it shows after the next check.
  const entry = page.getByText("New lead: Acme Kennels replied");
  await expect(async () => {
    await page.goto("/inbox");
    await expect(entry).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 100_000, intervals: [2_000, 5_000] });
  // The not-interested reply and the newsletter notified nobody (a reply on no item writes no entry of its own).
  await expect(page.getByText("Nope Inc")).toHaveCount(0);
  await expect(page.getByText("Weekly Digest")).toHaveCount(0);

  // The entry opens the new item, named for the company, with her reply on its Emails tab.
  await entry.click();
  const panel = page.getByRole("dialog");
  await expect(panel).toContainText("Acme Kennels");
  await panel.getByRole("tab", { name: /^Emails/ }).click();
  // Her address is on the item's contact now, so the mailbox's next look brings the reply in.
  // The AI's reason repeats her first sentence, so the text can show twice.
  await expect(panel.getByText("Sounds good, call me Thursday.").first()).toBeVisible({ timeout: 90_000 });

  // On the board: the lead. The reply that said no made no item, and neither did the newsletter.
  await page.goto(boardUrl);
  await expect(page.getByRole("row", { name: /Acme Kennels/ })).toBeVisible();
  // The person is the company's subitem.
  await page.getByRole("button", { name: "Show subitems of Acme Kennels" }).click();
  await expect(page.getByRole("row", { name: /Dana Smith/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Nope Inc|pat@nope/ })).toHaveCount(0);
  await expect(page.getByRole("row", { name: /Weekly Digest|letters\.test/ })).toHaveCount(0);

  // Pat's no is kept in Inbox → Replies → Not interested, read by the AI and with its reason.
  await page.goto("/inbox?tab=replies");
  await page.getByRole("tab", { name: "Not interested", exact: true }).click();
  const no = page.getByRole("group", { name: "Replies" }).getByRole("listitem").filter({ hasText: "K9 records for Nope" });
  await expect(no).toBeVisible({ timeout: 30_000 });
  await expect(no.getByText("Not interested", { exact: true })).toBeVisible();
  await expect(no).toContainText("Not interested, we already use another tool.");
});
