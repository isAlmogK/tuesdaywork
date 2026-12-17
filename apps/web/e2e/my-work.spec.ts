import { expect, test, type Page } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

/** On an open board: adds an item to Tasks and makes `email` its Owner, so it shows in that user's My Work. */
async function addMyItem(page: Page, email: string, name: string) {
  const add = page.getByLabel("Add item to Tasks");
  await add.fill(name);
  await add.press("Enter");
  const row = page.getByRole("row", { name: new RegExp(name) });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  const owner = row.locator('[data-column="Owner"]');
  await owner.click();
  await page.getByRole("option", { name: email }).click();
  await page.keyboard.press("Escape");
  await expect(owner.locator('[data-slot="avatar"]')).toHaveCount(1);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
}

test("an item I own shows under Without a date with no pin button, snoozing takes it out, and the Inbox starts empty", async ({ page }) => {
  const email = await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Work Team", workspace: "Ops", board: "Launch" });

  const add = page.getByLabel("Add item to Tasks");
  await add.fill("Write launch post");
  await add.press("Enter");
  const row = page.getByRole("row", { name: /Write launch post/ });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Owner: me. The people editor lists members as options and takes several; it saves once when it closes (Esc).
  const owner = row.locator('[data-column="Owner"]');
  await owner.click();
  await page.getByRole("option", { name: email }).click();
  await page.keyboard.press("Escape");
  await expect(owner.locator('[data-slot="avatar"]')).toHaveCount(1);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);

  // The item has no date, so it is not in Focus: Focus is due today or running today (pickFocus in
  // packages/core/src/my-work/score.ts). It is in the Without a date section below Focus.
  const focus = page.getByRole("list", { name: "Focus" });
  const noDate = page.getByRole("list", { name: "Without a date" }).getByRole("listitem", { name: "Write launch post" });
  await expect(noDate).toBeVisible();
  await expect(focus.getByRole("listitem", { name: "Write launch post" })).toHaveCount(0);

  // There is no pinning: no pin button on the row, and the item stays where it is.
  await noDate.hover();
  await expect(page.getByRole("button", { name: /^(Pin|Unpin) / })).toHaveCount(0);
  await expect(noDate).toBeVisible();

  // A snoozed item leaves its section.
  await noDate.getByRole("button", { name: "Snooze Write launch post", exact: true }).click();
  await page.getByRole("menuitem", { name: "Tomorrow" }).click();
  await expect(noDate).toHaveCount(0);

  await page.getByRole("link", { name: /^Inbox/ }).click();
  await expect(page).toHaveURL(/\/inbox/);
  await expect(page.getByText("Nothing in your Inbox.")).toBeVisible();
});

test("the Boards tab has a section per board with my items, and a board hidden from its menu comes back with Show", async ({ page }) => {
  const email = await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Work Team", workspace: "Marketing", board: "Launch" });
  await addMyItem(page, email, "Write launch post");
  await page.getByRole("button", { name: "New board in Marketing" }).click();
  await page.getByPlaceholder("Board name").fill("Ops");
  await page.getByPlaceholder("Board name").press("Enter");
  await expect(page.getByRole("heading", { name: "Ops" })).toBeVisible();
  await addMyItem(page, email, "Renew domains");

  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);
  await page.getByRole("tab", { name: "Boards" }).click();
  const panel = page.getByRole("tabpanel", { name: "Boards" });
  // One section per board, in sidebar order, each listing its item.
  const lists = panel.getByRole("list");
  await expect(lists).toHaveCount(2);
  await expect(lists.nth(0)).toHaveAccessibleName("Launch");
  await expect(lists.nth(1)).toHaveAccessibleName("Ops");
  await expect(panel.getByRole("list", { name: "Launch" }).getByRole("listitem", { name: "Write launch post" })).toBeVisible();
  await expect(panel.getByRole("list", { name: "Ops" }).getByRole("listitem", { name: "Renew domains" })).toBeVisible();

  await panel.getByRole("button", { name: "Launch board menu" }).click();
  await page.getByRole("menuitem", { name: "Hide from my My Work" }).click();
  await expect(panel.getByRole("list", { name: "Launch" })).toHaveCount(0);
  const hiddenToggle = panel.getByRole("button", { name: "Hidden from your My Work 1" });
  await expect(hiddenToggle).toBeVisible();

  // The hidden list starts collapsed.
  await hiddenToggle.click();
  await panel.getByRole("button", { name: "Show", exact: true }).click();
  await expect(panel.getByRole("list", { name: "Launch" }).getByRole("listitem", { name: "Write launch post" })).toBeVisible();
  await expect(hiddenToggle).toHaveCount(0);
});

test("Counts for My Work on a Date column shows in the Boards tab's Dates for My Work, and unchecking it there clears it", async ({ page }) => {
  const email = await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Dates Team", workspace: "Ops", board: "Launch" });
  await addMyItem(page, email, "Ship pricing page");

  // A new board's Date column is "Due date". Count it for My Work in its settings.
  await page.getByRole("button", { name: "Due date column menu" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  const settings = page.getByRole("dialog", { name: "Due date settings" });
  await settings.getByRole("checkbox", { name: "Counts for My Work" }).click();
  await expect(settings.getByRole("checkbox", { name: "Counts for My Work" })).toBeChecked();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await settings.getByRole("button", { name: "Close", exact: true }).click();

  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await page.getByRole("tab", { name: "Boards" }).click();
  await page.getByRole("tabpanel", { name: "Boards" }).getByRole("button", { name: "Launch board menu" }).click();
  await page.getByRole("menuitem", { name: "Dates for My Work…" }).click();
  const dialog = page.getByRole("dialog", { name: "Dates for My Work" });
  await expect(dialog.getByRole("checkbox", { name: /Due date/ })).toBeChecked();

  await dialog.getByRole("checkbox", { name: /Due date/ }).click();
  await expect(dialog.getByText("Using the first Date column, then the Timeline.")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("tabpanel", { name: "Boards" }).getByRole("button", { name: "Launch board menu" }).click();
  await page.getByRole("menuitem", { name: "Dates for My Work…" }).click();
  await expect(page.getByRole("dialog", { name: "Dates for My Work" }).getByRole("checkbox", { name: /Due date/ })).not.toBeChecked();
});

test("adding under Today with a Status and Priority chip keeps the task under Today", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Add Team", workspace: "Ops", board: "Launch" });
  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);

  // An empty My Work still has Today's add row under the empty state. The board chip starts on the only board.
  const today = page.getByLabel("Add task to Today");
  await today.fill("Call Dana");
  // The Status and Priority chips show once the name has text, each named "<column>: <label or none>".
  await page.getByRole("button", { name: "Status: none", exact: true }).click();
  await page.getByRole("option", { name: "In Progress", exact: true }).click();
  await expect(page.getByRole("button", { name: "Status: In Progress", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Priority: none", exact: true }).click();
  await page.getByRole("option", { name: "High", exact: true }).click();
  await expect(page.getByRole("button", { name: "Priority: High", exact: true })).toBeVisible();
  await today.press("Enter");
  await expect(page.getByText("Added to Launch, due today")).toBeVisible();

  // Due today and High would score into Focus on a fresh load, but Focus stays put while the page is open: the task
  // stays under Today with both values.
  const row = page.getByRole("list", { name: "Today" }).getByRole("listitem", { name: "Call Dana" });
  await expect(row).toBeVisible();
  await expect(row.getByRole("button", { name: "Status for Call Dana" })).toContainText("In Progress");
  await expect(row.getByRole("button", { name: "Priority for Call Dana" })).toContainText("High");
  await expect(page.getByRole("list", { name: "Focus" }).getByRole("listitem", { name: "Call Dana" })).toHaveCount(0);
  // The name and picks clear, ready for the next task.
  await expect(today).toHaveValue("");
});

test("setting priority on a row keeps it in its section", async ({ page }) => {
  const email = await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Work Team", workspace: "Ops", board: "Launch" });
  await addMyItem(page, email, "Write launch post");
  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);

  const noDate = page.getByRole("list", { name: "Without a date" }).getByRole("listitem", { name: "Write launch post" });
  await expect(noDate).toBeVisible();
  const priority = noDate.getByRole("button", { name: "Priority for Write launch post" });
  await priority.click();
  await page.getByRole("option", { name: "High", exact: true }).click();

  // High would put it in Focus on a fresh load; while the page is open it stays under Without a date.
  await expect(priority).toContainText("High");
  await expect(noDate).toBeVisible();
  await expect(page.getByRole("list", { name: "Focus" }).getByRole("listitem", { name: "Write launch post" })).toHaveCount(0);
});

test("New task creates with a field set, and Create another keeps the dialog open with an empty name", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Dialog Team", workspace: "Ops", board: "Launch" });
  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);

  await page.getByRole("button", { name: "New task", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Task name", { exact: true }).fill("Plan offsite");
  // A field row is a button named by its column title; clicking opens the column's own label picker.
  await dialog.getByRole("button", { name: "Status", exact: true }).click();
  await page.getByRole("option", { name: "In Progress", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Status", exact: true })).toContainText("In Progress");

  await dialog.getByRole("checkbox", { name: "Create another" }).click();
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText(/Added "Plan offsite" to Launch/)).toBeVisible();
  // The dialog stays open on the same board with a blank name.
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Task name", { exact: true })).toHaveValue("");

  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Without a date" }).getByRole("listitem", { name: "Plan offsite" })).toBeVisible();
});

test("the Standup tab lists an item marked done today, and the banner shows on a standup day until closed", async ({ page }) => {
  const email = await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Standup Team", workspace: "Ops", board: "Launch" });
  await addMyItem(page, email, "Ship pricing page");
  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);
  await page.getByRole("button", { name: "Mark Ship pricing page done", exact: true }).click();
  // The row shows Done, fades and leaves about half a second later; the toast means the save went through.
  await expect(page.getByText("Done: Ship pricing page")).toBeVisible();

  // Today's weekday in the browser's time zone (My Work saves the browser's zone).
  const todayName = await page.evaluate(() => new Date().toLocaleDateString("en-US", { weekday: "long" }));
  await page.getByRole("tab", { name: "Standup" }).click();
  await page.getByRole("group", { name: "Standup days" }).getByRole("button", { name: todayName }).click();
  await expect(page.getByRole("region", { name: "Done" }).getByText("Ship pricing page")).toBeVisible();

  await page.getByRole("tab", { name: "My Work" }).click();
  const banner = page.getByRole("region", { name: "Standup today" });
  await expect(banner).toBeVisible();
  await banner.getByRole("button", { name: "Close" }).click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  // The days were saved (so a missing banner means the close was remembered, not that the days are gone).
  await page.getByRole("tab", { name: "Standup" }).click();
  await expect(page.getByRole("group", { name: "Standup days" }).getByRole("button", { name: todayName })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: "My Work" }).click();
  await expect(page.getByRole("region", { name: "Standup today" })).toHaveCount(0);
});

test("a subitem added from a My Work row is assigned to me and shows under its board and parent", async ({ page }) => {
  const email = await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Work Team", workspace: "Ops", board: "Launch" });
  await addMyItem(page, email, "Write launch post");
  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);

  const parent = page.getByRole("list", { name: "Without a date" }).getByRole("listitem", { name: "Write launch post" });
  await parent.hover();
  await parent.getByRole("button", { name: "Add subitem to Write launch post" }).click();
  const box = page.getByRole("textbox", { name: "Add subitem to Write launch post" });
  await expect(box).toBeFocused();
  await box.fill("Draft outline");
  await box.press("Enter");

  // Assigned to me through the subitems' Owner column, so it is in My Work, named with its board and parent.
  const sub = page.getByRole("listitem", { name: "Draft outline" });
  await expect(sub).toBeVisible();
  await expect(sub).toContainText("Launch · Write launch post");
  // The box stays open for the next one, and a subitem's own row has no Add subitem button.
  await expect(box).toHaveValue("");
  await expect(sub.getByRole("button", { name: "Add subitem to Draft outline" })).toHaveCount(0);
});
