import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

interface Sent { address: string; mail: { to: string[]; subject: string; inReplyTo: string | null; text: string } }

// The server runs with TUESDAY_E2E=1, so mailboxes are an in-memory double (lib/test-gmail.ts): nothing reaches Google.
test("connect a mailbox, see a lead's reply on the item, and answer it from there", async ({ page }) => {
  // The server's worker may check the new mailbox before the message arrives; the next check is up to 60 seconds later.
  test.setTimeout(150_000);
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Email Team", workspace: "Sales", board: "Pipeline" });
  const boardId = boardUrl.match(/\/boards\/([0-9a-f-]{36})/)![1]!;
  const mailbox = `sales-${Date.now()}@studio.test`;
  const seeded = await page.request.post("/api/test/mailbox", { data: { seed: { boardId, item: "Acme Kennels", address: "dana@acme.test" } } });
  expect(seeded.ok()).toBe(true);

  // Settings → Email: a wrong app password is refused with the reason, the right one connects.
  await page.goto("/settings/email");
  await expect(page.getByText("No mailbox connected yet.")).toBeVisible();
  await page.getByRole("button", { name: "Connect mailbox" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Email address").fill(mailbox);
  await form.getByLabel("Name recipients see").fill("Alex");
  // A team with one board connects to it without a click: its checkbox is already ticked.
  await expect(form.getByRole("checkbox", { name: "Pipeline" })).toBeChecked();
  await form.getByLabel("App password").fill("wrong");
  await form.getByRole("button", { name: "Connect mailbox" }).click();
  await expect(form.getByRole("alert")).toContainText("Google didn't accept that address and app password.");
  // Typed the way Google shows it, in four groups.
  await form.getByLabel("App password").fill("test test test test");
  await form.getByRole("button", { name: "Connect mailbox" }).click();
  const connected = page.getByRole("list", { name: "Connected mailboxes" });
  await expect(connected.getByText(mailbox)).toBeVisible();
  await expect(connected).toContainText("Pipeline");

  // The lead answers. The test route puts her message in the mailbox and runs the check.
  const delivered = await page.request.post("/api/test/mailbox", {
    data: { deliver: { address: mailbox, from: { address: "dana@acme.test", name: "Dana Smith" }, subject: "Re: K9 records", text: "Sounds good, call me Thursday." } },
  });
  expect(delivered.ok()).toBe(true);
  const { messageId } = (await delivered.json()) as { messageId: string };

  // The Inbox entry opens the item on its Emails tab. If the worker checked the mailbox just before the message came,
  // it shows after the next check, so the Inbox is loaded again until it does.
  // The entry is written after the AI reads the reply and starts with the label. This team has saved no AI key, so it reads
  // "Needs a look" and says why.
  const entry = page.getByText("Needs a look · Dana Smith: No AI key is set.");
  await expect(async () => {
    await page.goto("/inbox");
    await expect(entry).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000, intervals: [2_000, 5_000] });
  await entry.click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("tab", { name: /^Emails/ })).toHaveAttribute("aria-selected", "true");
  const thread = panel.getByRole("list", { name: "Emails on this item" }).getByRole("listitem").filter({ hasText: "Re: K9 records" }).first();
  await expect(thread).toContainText("Sounds good, call me Thursday.");

  // Answer from the item. The draft waits while the updates are looked at.
  await thread.getByRole("button", { name: "Write reply" }).click();
  await thread.getByLabel("Write a reply").fill("Thursday at 10 works.");
  await panel.getByRole("tab", { name: /^Updates/ }).click();
  await expect(panel.getByLabel("Write an update")).toBeVisible();
  await expect(panel.getByLabel("Write a reply")).toBeHidden();
  await panel.getByRole("tab", { name: /^Emails/ }).click();
  await expect(thread.getByLabel("Write a reply")).toHaveValue("Thursday at 10 works.");
  await thread.getByRole("button", { name: "Send reply" }).click();
  await expect(thread).toContainText("Thursday at 10 works.");

  // It leaves through the mailbox, as a reply to her message, with her words quoted.
  const sentFrom = async () => ((await (await page.request.get("/api/test/mailbox")).json()) as { sent: Sent[] }).sent.filter((s) => s.address === mailbox);
  await expect.poll(async () => (await sentFrom()).length, { timeout: 15_000 }).toBe(1);
  const [sent] = await sentFrom();
  expect(sent!.mail).toMatchObject({ to: ["dana@acme.test"], subject: "Re: K9 records", inReplyTo: messageId });
  expect(sent!.mail.text).toContain("Thursday at 10 works.");
  expect(sent!.mail.text).toContain("> Sounds good, call me Thursday.");
  // "Sending…" gives way once the Emails tab looks again.
  await expect(thread.getByText("Sending…")).toHaveCount(0, { timeout: 15_000 });
});
