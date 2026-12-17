import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, saveTeamAiKey, signInAsNewUser } from "./helpers";

// The server runs with TUESDAY_E2E=1: mailboxes are lib/test-gmail.ts and the AI that labels replies is lib/test-ai.ts,
// which reads the words of a reply ("pricing" is Hot, "not interested" is Not interested). Nothing leaves the machine.
test("a mailbox on two boards keeps every reply, labels each one, and the engaged one becomes a lead", async ({ page }) => {
  // The server's worker may check the mailbox just before the messages arrive; the next check is up to 60 seconds later.
  test.setTimeout(240_000);
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Replies Team", workspace: "Sales", board: "Pipeline" });
  await page.getByRole("button", { name: "New board in Sales" }).click();
  await page.getByPlaceholder("Board name").fill("Outreach");
  await page.getByPlaceholder("Board name").press("Enter");
  await expect(page.getByRole("heading", { name: "Outreach" })).toBeVisible();
  const mailbox = `sales-${Date.now()}@studio.test`;

  // Settings → AI keys: any text is accepted as the team's key.
  await saveTeamAiKey(page);

  // Settings → Email: one mailbox, two boards, and new people go to Pipeline.
  await page.goto("/settings/email");
  await page.getByRole("button", { name: "Connect mailbox" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Email address").fill(mailbox);
  await form.getByLabel("Name recipients see").fill("Alex");
  await form.getByLabel("App password").fill("test test test test");
  await form.getByRole("checkbox", { name: "Pipeline" }).click();
  await form.getByRole("checkbox", { name: "Outreach" }).click();
  await form.getByRole("combobox", { name: "New people go to" }).click();
  await page.getByRole("option", { name: "Pipeline", exact: true }).click();
  await form.getByRole("button", { name: "Connect mailbox" }).click();
  const connected = page.getByRole("list", { name: "Connected mailboxes" });
  await expect(connected.getByText(mailbox)).toBeVisible();
  await expect(connected).toContainText("Pipeline");
  await expect(connected).toContainText("Outreach");
  // The AI switch is on by default and says where the text goes.
  await expect(connected.getByRole("switch", { name: "Read replies with AI" })).toBeChecked();
  await expect(connected).toContainText("Each reply's text goes to Anthropic with your team's key, to label it.");

  // The recipe on Pipeline: no lookup is needed, the person defaults to the signed-in user.
  await page.goto(boardUrl);
  await page.getByRole("button", { name: /^Automate/ }).click();
  const center = page.getByRole("dialog", { name: "Automations" });
  await center.getByRole("button", { name: "New rule" }).click();
  await center.getByRole("button", { name: /^Leads from cold email replies/ }).click();
  await page.getByRole("dialog", { name: "Leads from cold email replies" }).getByRole("button", { name: "Create rules" }).click();
  const rules = center.getByRole("list", { name: "Rules" });
  await expect(rules.getByText("New lead from a cold email reply")).toBeVisible();
  await expect(rules.getByText("Daily replies summary")).toBeVisible();
  await page.keyboard.press("Escape");

  // The mailbox sent three emails and got three answers, one of them an automatic one. A fourth message answers nothing.
  const sent = (to: string, name: string, subject: string, threadId: string) => ({
    address: mailbox, from: { address: mailbox, name: "Alex" }, to: [{ address: to, name }], subject, text: `Hi ${name}, do you keep your K9 records on paper?`, threadId,
  });
  const delivered = await page.request.post("/api/test/mailbox", {
    data: { deliverAll: [
      sent("lee@new.test", "Lee", "Boarding software", "t-lee"),
      { address: mailbox, from: { address: "lee@new.test", name: "Lee Wong" }, subject: "Re: Boarding software", text: "What's the pricing for 3 locations?", threadId: "t-lee" },
      sent("pat@nope.test", "Pat", "Kennel tools", "t-pat"),
      { address: mailbox, from: { address: "pat@nope.test", name: "Pat Lee" }, subject: "Re: Kennel tools", text: "Not interested, we already use another tool.", threadId: "t-pat" },
      sent("sam@away.test", "Sam", "Dog records", "t-sam"),
      { address: mailbox, from: { address: "sam@away.test", name: "Sam Away" }, subject: "Automatic reply: Dog records", text: "I am out of the office until Monday.", threadId: "t-sam", autoReply: true },
      { address: mailbox, from: { address: "news@letters.test", name: "Weekly Digest" }, subject: "This week", text: "Ten links." },
    ] },
  });
  expect(delivered.ok()).toBe(true);

  // Inbox → Replies → Needs you: Lee's question about pricing, read as Hot. The jobs may need the worker's next pass, so the page is loaded again until it shows.
  const list = page.getByRole("group", { name: "Replies" });
  // A conversation's row carries the subject of its first message, the mailbox's own.
  const lee = list.getByRole("listitem").filter({ hasText: "Boarding software" });
  await expect(async () => {
    await page.goto("/inbox?tab=replies");
    await expect(lee.getByText("Hot", { exact: true })).toBeVisible({ timeout: 3_000 });
    // Nothing else needs an answer once every reply is read: a no and an automatic reply are not engaged, and the fourth message was never kept.
    await expect(list.getByRole("listitem")).toHaveCount(1, { timeout: 3_000 });
  }).toPass({ timeout: 120_000, intervals: [2_000, 5_000] });
  await expect(lee).toContainText("What's the pricing for 3 locations?");

  // The recipe made Lee a lead: the Inbox says so, and the item's Emails tab holds the thread.
  const entry = page.getByText(/New lead: Lee Wong replied\./);
  await expect(async () => {
    await page.goto("/inbox");
    await expect(entry).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 100_000, intervals: [2_000, 5_000] });
  await entry.click();
  const panel = page.getByRole("dialog");
  await expect(panel).toContainText("Lee Wong");
  await panel.getByRole("tab", { name: /^Emails/ }).click();
  // Her address is on the item's contact now, so the history pull moves the thread onto the item.
  await expect(panel.getByText("What's the pricing for 3 locations?").first()).toBeVisible({ timeout: 90_000 });
  await page.keyboard.press("Escape");

  // Not interested and Auto keep the other two, each with its chip. They made no item and no Inbox entry.
  await page.goto("/inbox?tab=replies");
  await page.getByRole("tab", { name: "Not interested", exact: true }).click();
  const no = list.getByRole("listitem").filter({ hasText: "Kennel tools" });
  await expect(no.getByText("Not interested", { exact: true })).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  // A reply on no item opens in a side panel, where it can still become a lead.
  await no.getByRole("button", { name: /Kennel tools/ }).first().click();
  const side = page.getByRole("dialog");
  await expect(side.getByRole("button", { name: "Add as lead" })).toBeVisible();
  await expect(side.getByRole("button", { name: "Change label" })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: "Auto", exact: true }).click();
  const auto = list.getByRole("listitem").filter({ hasText: "Dog records" });
  await expect(auto.getByText("Auto-reply", { exact: true })).toBeVisible();
  await expect(auto).toContainText("Automatic reply.");
  await expect(list.getByRole("listitem")).toHaveCount(1);

  // All holds the three kept conversations, not the message that answered nothing.
  await page.getByRole("tab", { name: "All", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByText("Weekly Digest")).toHaveCount(0);

  // Mark done takes Lee's reply out of Needs you.
  await page.getByRole("tab", { name: "Needs you", exact: true }).click();
  await list.getByRole("button", { name: /^Mark done: Lee Wong, Boarding software/ }).click();
  await expect(page.getByText("No replies need you.")).toBeVisible();
  // Done holds it now, and All shows only what is still open.
  await page.getByRole("tab", { name: "Done", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("button", { name: /^Mark not done: Lee Wong, Boarding software/ })).toBeAttached();
  await page.getByRole("tab", { name: "All", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
});
