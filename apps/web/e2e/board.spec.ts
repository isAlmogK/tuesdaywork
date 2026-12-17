import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("sign in, set up a team, add an item, set its status and drag it on the kanban", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "E2E Team", workspace: "Marketing", board: "Launch" });

  const addItem = page.getByLabel("Add item to Tasks");
  await addItem.fill("Write launch post");
  await addItem.press("Enter");
  const row = page.getByRole("row", { name: /Write launch post/ });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  const status = row.locator('[data-column="Status"]');
  await status.click();
  await page.getByRole("option", { name: "Done" }).click();
  await expect(status).toHaveText("Done");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  await page.getByRole("tab", { name: "Kanban" }).click();
  await expect(page).toHaveURL(/view=kanban/);
  // dnd-kit gives a draggable card role="button" (aria-roledescription "draggable"), so it is not an "article".
  const card = page.getByRole("region", { name: "Done" }).getByRole("button", { name: "Write launch post" });
  await expect(card).toBeVisible();
  // A new board's five Status lanes are wider than the window and Done is the last: scroll to it, so the card and
  // the Stuck lane before it are on screen for the mouse.
  await card.scrollIntoViewIfNeeded();

  const stuck = page.getByRole("region", { name: "Stuck" });
  const from = await card.boundingBox();
  const to = await stuck.boundingBox();
  if (!from || !to) throw new Error("card or lane is not on screen");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 20 });
  await page.mouse.up();

  await expect(stuck.getByRole("button", { name: "Write launch post" })).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByRole("region", { name: "Stuck" }).getByRole("button", { name: "Write launch post" })).toBeVisible();
});

test("a board from another team shows the not-found page", async ({ page, browser }) => {
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Team A", workspace: "Ops", board: "Private plans" });

  const other = await browser.newPage();
  await signInAsNewUser(other);
  await createTeamWorkspaceBoard(other, { team: "Team B", workspace: "Ops", board: "Mine" });
  await other.goto(boardUrl);
  await expect(other.getByRole("heading", { name: "Not found" })).toBeVisible();
  await other.close();
});
