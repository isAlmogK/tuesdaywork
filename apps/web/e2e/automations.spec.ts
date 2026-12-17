import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, pickOption, signInAsNewUser } from "./helpers";

test("a recipe rule moves an item when its Status changes to Done, and the run shows in the history", async ({ page }) => {
  // The default 30 s would cut short the 30 s wait for the rule to run below.
  test.setTimeout(90_000);
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Automation Team", workspace: "Ops", board: "Launch" });

  // A Done group for the rule to move items into.
  await page.getByRole("button", { name: "New group" }).click();
  await page.getByTitle("New group (double-click to rename)").dblclick();
  await page.getByLabel("Group name").fill("Done");
  await page.getByLabel("Group name").press("Enter");
  await expect(page.getByRole("button", { name: "Collapse Done" })).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  await page.getByRole("button", { name: /^Automate/ }).click();
  const panel = page.getByRole("dialog", { name: "Automations" });
  await panel.getByRole("button", { name: "New rule" }).click();
  await panel.getByRole("button", { name: "When Status changes to something, move the item to a group." }).click();
  await expect(panel.getByRole("button", { name: "Save rule" })).toBeDisabled();
  await pickOption(panel, "Changes to", "Done");
  await pickOption(panel, "Action 1 group", "Done");
  await expect(panel.getByRole("status", { name: "Sentence" })).toHaveText("When Status changes to Done, move the item to Done");
  await panel.getByRole("button", { name: "Save rule" }).click();
  await expect(panel.getByRole("list", { name: "Rules" }).getByRole("listitem").filter({ hasText: "When Status changes to Done, move the item to Done" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page).not.toHaveURL(/[?&]automations=/);
  // The panel is a modal dialog, which hides the page behind it from the accessibility tree, so check the count now.
  await expect(page.getByRole("button", { name: "Automate (1 on)" })).toBeVisible();

  const addItem = page.getByLabel("Add item to Tasks");
  await addItem.fill("Write launch post");
  await addItem.press("Enter");
  const row = page.getByRole("row", { name: /Write launch post/ });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await row.locator('[data-column="Status"]').click();
  await page.getByRole("option", { name: "Done" }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // The rule runs right after the change (after() and the worker); the board shows it after a reload. With Tasks
  // collapsed, the row is visible only once it sits in Done. Checking for "Expand Tasks" makes sure the collapse took,
  // so a lost click can't pass with the row still in Tasks. A collapsed group stays collapsed over a reload, so a
  // second try, after a first one that came before the rule ran, finds Tasks already collapsed.
  await expect(async () => {
    await page.reload();
    const collapse = page.getByRole("button", { name: "Collapse Tasks" });
    const collapsed = page.getByRole("button", { name: "Expand Tasks" });
    await expect(collapse.or(collapsed)).toBeVisible({ timeout: 5_000 });
    if (await collapse.isVisible()) await collapse.click({ timeout: 5_000 });
    await expect(collapsed).toBeVisible({ timeout: 1_000 });
    await expect(page.getByRole("row", { name: /Write launch post/ })).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });

  await page.getByRole("button", { name: /^Automate/ }).click();
  await panel.getByRole("button", { name: "Rule actions" }).click();
  await page.getByRole("menuitem", { name: "Run history" }).click();
  const latest = panel.getByRole("list", { name: "Runs" }).getByRole("listitem").first();
  await expect(latest).toContainText("Succeeded");
  await expect(latest.getByRole("button", { name: "Write launch post" })).toBeVisible();
});

test("Escape closes a rule's picker, not the center, and Back with unsaved changes asks first", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Guard Team", workspace: "Ops", board: "Launch" });
  await page.getByRole("button", { name: /^Automate/ }).click();
  const panel = page.getByRole("dialog", { name: "Automations" });
  await panel.getByRole("button", { name: "New rule" }).click();
  await panel.getByRole("button", { name: "When Status changes to something, move the item to a group." }).click();

  // Escape closes the open list and leaves the center open.
  await panel.getByRole("combobox", { name: /^Changes to: / }).click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox")).toBeHidden();
  await expect(panel).toBeVisible();

  // An unsaved change, then the browser's Back: the center stays and asks.
  await pickOption(panel, "Changes to", "Done");
  await page.goBack();
  const confirm = page.getByRole("alertdialog", { name: "Discard changes to this rule?" });
  await expect(confirm).toBeVisible();
  await expect(page).toHaveURL(/[?&]automations=/);
  await confirm.getByRole("button", { name: "Keep editing" }).click();
  await expect(confirm).toBeHidden();
  await expect(panel.getByRole("combobox", { name: "Changes to: Done" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Save rule" })).toBeVisible();

  // Keep editing puts the guard back, so a second Back asks again; Discard then leaves the center.
  await expect.poll(() => page.evaluate(() => (history.state as Record<string, unknown> | null)?.__tuesdayRuleDraft === true)).toBe(true);
  await page.goBack();
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Discard" }).click();
  await expect(panel).toBeHidden();
  await expect(page).not.toHaveURL(/[?&]automations=/);
});
