import { expect, test, type Page } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

async function addItems(page: Page, names: string[]) {
  const add = page.getByLabel("Add item to Tasks");
  for (const name of names) {
    await add.fill(name);
    await add.press("Enter");
    await expect(page.getByRole("checkbox", { name: `Select ${name}`, exact: true })).toBeAttached();
  }
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
}

/** The top-level rows' names, top to bottom (each row's checkbox is "Select <name>"). */
function rowOrder(page: Page): Promise<string[]> {
  return page.getByRole("checkbox", { name: /^Select (?!all in )/ })
    .evaluateAll((els) => els.map((el) => (el.getAttribute("aria-label") ?? "").replace(/^Select /, "")));
}

const row = (page: Page, name: string) =>
  page.getByRole("row").filter({ has: page.getByRole("checkbox", { name: `Select ${name}`, exact: true }) });

async function setUp(page: Page, team: string) {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team, workspace: "Ops", board: "Rows" });
  await addItems(page, ["Write brief", "Ship launch", "Plan review"]);
}

test("Duplicate in a row's menu puts the copy directly under it", async ({ page }) => {
  await setUp(page, "Rows Duplicate Team");
  await page.getByRole("button", { name: "Write brief menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Duplicate", exact: true }).click();
  await expect.poll(() => rowOrder(page)).toEqual(["Write brief", "Write brief copy", "Ship launch", "Plan review"]);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await page.reload();
  await expect.poll(() => rowOrder(page)).toEqual(["Write brief", "Write brief copy", "Ship launch", "Plan review"]);
});

test("the bulk bar sets a status on every selected row", async ({ page }) => {
  await setUp(page, "Rows Status Team");
  await page.getByRole("checkbox", { name: "Select Write brief", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Plan review", exact: true }).click();
  const bar = page.getByRole("group", { name: "Selected items" });
  await expect(bar).toContainText("2 selected");

  await bar.getByRole("button", { name: "Status", exact: true }).click();
  await page.getByRole("option", { name: "Done" }).click();
  await expect(row(page, "Write brief").locator('[data-column="Status"]')).toHaveText("Done");
  await expect(row(page, "Plan review").locator('[data-column="Status"]')).toHaveText("Done");
  await expect(row(page, "Ship launch").locator('[data-column="Status"]')).not.toHaveText("Done");
  await expect(page.getByText("2 selected")).toHaveCount(0);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
});

test("deleting selected rows asks first, and Undo brings them back", async ({ page }) => {
  await setUp(page, "Rows Delete Team");
  await page.getByRole("checkbox", { name: "Select Write brief", exact: true }).click();
  await page.getByRole("checkbox", { name: "Select Ship launch", exact: true }).click();
  await page.getByRole("group", { name: "Selected items" }).getByRole("button", { name: "Delete", exact: true }).click();

  const confirm = page.getByRole("alertdialog", { name: "Delete 2 items?" });
  await confirm.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(() => rowOrder(page)).toEqual(["Plan review"]);
  await expect(page.getByText("Deleted 2 items")).toBeVisible();

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => rowOrder(page)).toEqual(["Write brief", "Ship launch", "Plan review"]);
});

test("right-click on a row moves it to another group", async ({ page }) => {
  await setUp(page, "Rows Move Team");
  await page.getByRole("button", { name: "New group", exact: true }).click();
  await expect(page.getByRole("button", { name: "Collapse New group" })).toBeVisible();

  await page.getByRole("button", { name: "Ship launch", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to group" }).click();
  await page.getByRole("menuitemcheckbox", { name: "New group" }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Folding the new group hides the moved row and nothing else.
  await page.getByRole("button", { name: "Collapse New group" }).click();
  await expect(row(page, "Ship launch")).toHaveCount(0);
  await expect(row(page, "Write brief")).toBeVisible();
  await expect(row(page, "Plan review")).toBeVisible();
});

test("right-click on a row moves it to another board", async ({ page }) => {
  await signInAsNewUser(page);
  const rows = await createTeamWorkspaceBoard(page, { team: "Rows Board Move Team", workspace: "Ops", board: "Rows" });
  await addItems(page, ["Write brief", "Ship launch"]);
  await page.getByRole("button", { name: "New board in Ops" }).click();
  await page.getByPlaceholder("Board name").fill("Archive");
  await page.getByPlaceholder("Board name").press("Enter");
  await expect(page.getByRole("heading", { name: "Archive" })).toBeVisible();
  await page.goto(rows);

  await page.getByRole("button", { name: "Ship launch", exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to board…" }).click();
  // Archive is the team's only other board, so it is already picked; its first group fills in once it loads.
  const dialog = page.getByRole("dialog", { name: "Move “Ship launch” to another board" });
  await expect(dialog.getByRole("combobox", { name: "Board" })).toHaveText("Ops / Archive");
  await expect(dialog.getByRole("combobox", { name: "Group" })).toBeVisible();
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("Moved to Archive")).toBeVisible();
  await expect.poll(() => rowOrder(page)).toEqual(["Write brief"]);

  await page.getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Archive" })).toBeVisible();
  await expect.poll(() => rowOrder(page)).toEqual(["Ship launch"]);
});

test("dragging a row's handle onto another group's header moves it there", async ({ page }) => {
  await setUp(page, "Rows Drag Team");
  await page.getByRole("button", { name: "New group", exact: true }).click();
  const header = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Collapse New group" }) });
  await expect(header).toBeVisible();

  await row(page, "Ship launch").hover();
  const handle = page.getByRole("button", { name: "Drag Ship launch", exact: true });
  const from = await handle.boundingBox();
  const to = await header.boundingBox();
  if (!from || !to) throw new Error("handle or group header is not on screen");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 4 });
  await page.mouse.move(to.x + 200, to.y + to.height / 2, { steps: 20 });
  await page.mouse.up();
  await expect.poll(() => rowOrder(page)).toEqual(["Write brief", "Plan review", "Ship launch"]);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  await page.reload();
  await expect.poll(() => rowOrder(page)).toEqual(["Write brief", "Plan review", "Ship launch"]);
  // Folding the new group hides the moved row and nothing else.
  await page.getByRole("button", { name: "Collapse New group" }).click();
  await expect(row(page, "Ship launch")).toHaveCount(0);
  await expect(row(page, "Write brief")).toBeVisible();
});

test("Move down in a row's menu puts it below its neighbour", async ({ page }) => {
  await setUp(page, "Rows Step Team");
  await page.getByRole("button", { name: "Write brief menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move down", exact: true }).click();
  await expect.poll(() => rowOrder(page)).toEqual(["Ship launch", "Write brief", "Plan review"]);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await page.reload();
  await expect.poll(() => rowOrder(page)).toEqual(["Ship launch", "Write brief", "Plan review"]);
});

/** The groups' names, top to bottom (each group has a "<name> group menu" button). */
function groupOrder(page: Page): Promise<string[]> {
  return page.getByRole("button", { name: / group menu$/ })
    .evaluateAll((els) => els.map((el) => (el.getAttribute("aria-label") ?? "").replace(/ group menu$/, "")));
}

test("a group moves by its menu and by dragging its handle, and stays there", async ({ page }) => {
  await setUp(page, "Rows Group Order Team");
  await page.getByRole("button", { name: "New group", exact: true }).click();
  await expect.poll(() => groupOrder(page)).toEqual(["Tasks", "New group"]);

  await page.getByRole("button", { name: "New group group menu", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Move down", exact: true })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Move up", exact: true }).click();
  await expect.poll(() => groupOrder(page)).toEqual(["New group", "Tasks"]);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await page.reload();
  await expect.poll(() => groupOrder(page)).toEqual(["New group", "Tasks"]);

  // Drag New group below Tasks: past the middle of that group's rows.
  const header = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Collapse New group" }) });
  await header.hover();
  const from = await page.getByRole("button", { name: "Drag the New group group", exact: true }).boundingBox();
  const to = await row(page, "Plan review").boundingBox();
  if (!from || !to) throw new Error("handle or row is not on screen");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 12, { steps: 4 });
  await page.mouse.move(to.x + 200, to.y + to.height - 4, { steps: 20 });
  await page.mouse.up();
  await expect.poll(() => groupOrder(page)).toEqual(["Tasks", "New group"]);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await page.reload();
  await expect.poll(() => groupOrder(page)).toEqual(["Tasks", "New group"]);
});
