import { expect, test, type Page } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

async function addItems(page: Page, names: string[]) {
  const add = page.getByLabel("Add item to Tasks");
  for (const name of names) {
    await add.fill(name);
    await add.press("Enter");
    await expect(page.getByRole("row", { name: new RegExp(name) })).toBeVisible();
  }
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
}

async function setStatus(page: Page, item: string, label: string) {
  await page.getByRole("row", { name: new RegExp(item) }).locator('[data-column="Status"]').click();
  await page.getByRole("option", { name: label }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
}

test("a status filter hides the other items and is kept in the link", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Filter Team", workspace: "Ops", board: "Filters" });
  await addItems(page, ["Write brief", "Ship launch"]);
  await setStatus(page, "Ship launch", "Done");

  // Exact and in the toolbar: the board is called "Filters", so its "Change icon for Filters" buttons also match.
  await page.getByRole("toolbar", { name: "View controls" }).getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Add filter" }).click();
  await page.getByRole("combobox", { name: "Filter column" }).click();
  await page.getByRole("option", { name: "Status" }).click();
  await page.getByRole("combobox", { name: "Filter operator" }).click();
  await page.getByRole("option", { name: "is", exact: true }).click();
  // The checkbox shows the filter from the URL, which Next updates in a transition: check() reads the state once,
  // right after the click, and fails. Click, then wait for it to show as checked.
  const done = page.getByRole("checkbox", { name: "Done" });
  await done.click();
  await expect(done).toBeChecked();
  await page.keyboard.press("Escape");

  await expect(page).toHaveURL(/[?&]f=/);
  await expect(page.getByRole("row", { name: /Ship launch/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Write brief/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("row", { name: /Ship launch/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Write brief/ })).toHaveCount(0);
});

test("grouping by status shows a group per used label, and the last view comes back", async ({ page }) => {
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Group Team", workspace: "Ops", board: "Grouping" });
  await addItems(page, ["Write brief", "Ship launch"]);
  await setStatus(page, "Ship launch", "Done");

  await page.getByRole("button", { name: /Group by/ }).click();
  await page.getByRole("menuitemradio", { name: "Status", exact: true }).click();
  await expect(page).toHaveURL(/[?&]g=col\./);
  await expect(page.getByRole("button", { name: "Collapse Done" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse No status" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Collapse Tasks" })).toHaveCount(0);
  await expect(page.getByLabel("Add item to Tasks")).toHaveCount(0);

  await page.goto(boardUrl); // no view parameters: localStorage restores the last view
  await expect(page).toHaveURL(/[?&]g=col\./);
  await expect(page.getByRole("button", { name: "Collapse Done" })).toBeVisible();
});

test("the icon picker sets a board's icon and color in the header and the sidebar", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Icon Team", workspace: "Ops", board: "Roadmap" });
  const header = page.getByRole("main").getByRole("button", { name: "Change icon for Roadmap" });
  const sidebar = page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Change icon for Roadmap" });
  await expect(header).toHaveAttribute("data-icon", "layout-grid");

  await header.click();
  await page.getByLabel("Search icons").fill("rock");
  await page.getByRole("button", { name: "rocket", exact: true }).click();
  await page.getByRole("button", { name: "purple", exact: true }).click();
  await page.keyboard.press("Escape");

  await expect(header).toHaveAttribute("data-icon", "rocket");
  await expect(header).toHaveAttribute("data-color", "purple");
  await expect(sidebar).toHaveAttribute("data-icon", "rocket");
  // The header changes at once; the sidebar follows only after the save and refresh, so wait for both values
  // there before reloading, or the reload could cut off the color save.
  await expect(sidebar).toHaveAttribute("data-color", "purple");
  await page.reload();
  await expect(page.getByRole("main").getByRole("button", { name: "Change icon for Roadmap" })).toHaveAttribute("data-color", "purple");
});
