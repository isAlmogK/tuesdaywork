import { expect, type Page, test } from "@playwright/test";
import { createTeamWorkspaceBoard, pickOption, signInAsNewUser } from "./helpers";

/** The board's view tabs (Table, Kanban, Form) are role="tab", in the "Board views" tab list. */
const viewTab = (page: Page, name: string) => page.getByRole("tablist", { name: "Board views" }).getByRole("tab", { name, exact: true });

// The send_email action isn't part of this journey: CI has no SMTP server, so there is nothing to deliver to. Core's
// automation-email tests cover it with a fake mailer.
test("a Demo Request form built on the Form tab fills a board signed out, and Done moves the item to Sales Pipeline, where a rule sets its Status", async ({ page, browser }) => {
  // Two boards, two rules, a form and a 30 s wait for the rules to run: well past the default 30 s.
  test.setTimeout(120_000);
  await signInAsNewUser(page);
  const demoUrl = await createTeamWorkspaceBoard(page, { team: "Intake Team", workspace: "Sales", board: "Demo Request" });

  // Sales Pipeline, with a rule for items that arrive there.
  await page.getByRole("button", { name: "New board in Sales" }).click();
  await page.getByPlaceholder("Board name").fill("Sales Pipeline");
  await page.getByPlaceholder("Board name").press("Enter");
  await expect(page).not.toHaveURL(demoUrl);
  await expect(page.getByRole("heading", { name: "Sales Pipeline" })).toBeVisible();
  const pipelineUrl = page.url();
  await page.getByRole("button", { name: /^Automate/ }).click();
  const rules = page.getByRole("dialog", { name: "Automations" });
  await rules.getByRole("button", { name: "New rule" }).click();
  await rules.getByRole("button", { name: "When an item is moved to this board, set Status." }).click();
  await pickOption(rules, "Action 1 value", "In Progress");
  await expect(rules.getByRole("status", { name: "Sentence" })).toHaveText("When an item is moved to this board, set Status to In Progress");
  await rules.getByRole("button", { name: "Save rule" }).click();
  await expect(rules.getByRole("list", { name: "Rules" }).getByRole("listitem").filter({ hasText: "When an item is moved to this board, set Status to In Progress" })).toBeVisible();
  // The panels are modal dialogs, which hide the page behind them from the accessibility tree: close, then check.
  await page.keyboard.press("Escape");
  await expect(rules).toBeHidden();
  await expect(page.getByRole("button", { name: "Automate (1 on)" })).toBeVisible();

  // The form, built on Demo Request's Form tab. A board has no Form tab until it has a form: Add view → Form makes one.
  await page.goto(demoUrl);
  await expect(viewTab(page, "Table")).toBeVisible();
  await expect(viewTab(page, "Form")).toHaveCount(0);
  await page.getByRole("button", { name: "Add view" }).click();
  await page.getByRole("menuitem", { name: "Form" }).click();
  await expect(page).toHaveURL(/view=form/);
  await expect(page).toHaveURL(/form=[0-9a-f-]{36}/);
  await expect(viewTab(page, "Form")).toHaveAttribute("aria-selected", "true");
  const questions = page.getByRole("list", { name: "Questions" });
  const panel = page.getByRole("complementary", { name: "Question settings" });
  const label = panel.getByLabel("Label", { exact: true });
  // A new form asks only for the name.
  await expect(questions.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Edit question 1: Name" }).click();
  await label.fill("Company");
  // A board column from the "+" menu.
  await page.getByRole("button", { name: "Add a question at the end" }).click();
  await page.getByRole("menuitem", { name: "Priority" }).click();
  await expect(label).toHaveValue("Priority");
  await label.fill("How urgent is it?");
  // A new Single choice question makes its column; its label is focused.
  await page.getByRole("button", { name: "Add a question at the end" }).click();
  await page.getByRole("menuitem", { name: "Single choice" }).click();
  await expect(label).toBeFocused();
  await expect(label).toHaveValue("Single choice");
  await label.fill("Plan");
  await expect(questions.getByRole("listitem")).toHaveCount(3);
  await expect(page.getByTestId("form-save-state")).toHaveText("Saved");
  // Its column is named after the question.
  await expect(panel.getByText("Plan", { exact: true })).toBeVisible();
  // The placeholder choices are flagged, but they don't block publishing.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("list", { name: "Publish warnings" })).toContainText("Question 3: Rename the placeholder choices (Option 1, Option 2).");
  await page.getByRole("button", { name: "Publish anyway" }).click();
  await expect(page.getByText("Form published")).toBeVisible();
  await expect(page.getByRole("button", { name: /Demo Request.*Live/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  // The link, from the Settings tab.
  await page.getByRole("tab", { name: "Settings" }).click();
  const linkBox = page.getByLabel("Form link");
  await expect(linkBox).toHaveValue(/\/f\/[A-Za-z0-9_-]{32}$/);
  const link = await linkBox.inputValue();

  // The rule that moves a finished demo along.
  await page.goto(demoUrl);
  await page.getByRole("button", { name: /^Automate/ }).click();
  await rules.getByRole("button", { name: "New rule" }).click();
  await rules.getByRole("button", { name: "When Status changes to something, move the item to another board." }).click();
  await pickOption(rules, "Changes to", "Done");
  await pickOption(rules, "Action 1 board", "Sales Pipeline");
  await pickOption(rules, "Action 1 group", "Tasks");
  await expect(rules.getByRole("note", { name: "Values that carry over" })).toContainText("Carries over: Owner, Status, Due date, Priority.");
  await expect(rules.getByRole("status", { name: "Sentence" })).toHaveText("When Status changes to Done, move the item to Tasks on Sales Pipeline");
  await rules.getByRole("button", { name: "Save rule" }).click();
  await expect(rules.getByRole("list", { name: "Rules" }).getByRole("listitem").filter({ hasText: "When Status changes to Done, move the item to Tasks on Sales Pipeline" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(rules).toBeHidden();
  await expect(page.getByRole("button", { name: "Automate (1 on)" })).toBeVisible();

  // A prospect fills in the form, signed out: a fresh context has no session cookie.
  const visitor = await browser.newContext();
  const prospect = await visitor.newPage();
  await prospect.goto(link);
  await expect(prospect.getByRole("heading", { name: "Demo Request" })).toBeVisible();
  await expect(prospect.getByText("Made with Tuesday")).toBeVisible();
  // The hidden "Leave this empty" field is the honeypot: a person never fills it, so neither does this test.
  await prospect.getByLabel("Company").fill("Acme Corp");
  // Single-choice questions are the app's Select (form-select.tsx): open the list, then pick.
  await prospect.getByRole("combobox", { name: "How urgent is it?" }).click();
  await prospect.getByRole("option", { name: "High" }).click();
  await prospect.getByRole("combobox", { name: "Plan" }).click();
  await prospect.getByRole("option", { name: "Option 1" }).click();
  // The one fixed wait: Tuesday quietly drops a form sent within 3 seconds of the page loading (MIN_FILL_MS, a signed
  // load time), and nothing on the page changes when those 3 seconds pass, so there is nothing to wait for instead.
  await prospect.waitForTimeout(3_500);
  await prospect.getByRole("button", { name: "Submit" }).click();
  await expect(prospect.getByText("Thanks! Your answers were sent.")).toBeVisible();
  await visitor.close();

  // The item is on Demo Request. Done moves it to Sales Pipeline, where the other rule sets Status.
  await page.reload();
  const row = page.getByRole("row", { name: /Acme Corp/ });
  await expect(row).toBeVisible();
  await expect(row.locator('[data-column="Priority"]')).toContainText("High");
  await expect(row.locator('[data-column="Plan"]')).toContainText("Option 1");
  await row.locator('[data-column="Status"]').click();
  await page.getByRole("option", { name: "Done" }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // The rules run right after the change (after() and the worker); the board shows the result after a reload.
  await page.goto(pipelineUrl);
  await expect(async () => {
    await page.reload();
    const moved = page.getByRole("row", { name: /Acme Corp/ });
    await expect(moved).toBeVisible({ timeout: 1_000 });
    await expect(moved.locator('[data-column="Status"]')).toContainText("In Progress", { timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
});
