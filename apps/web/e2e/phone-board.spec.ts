import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("on a phone the board is a list, and an item opens in a full-width panel", async ({ page }) => {
  await signInAsNewUser(page);
  // Set up at desktop width: below 768px the sidebar (New workspace, New board) is a sheet behind the top bar.
  await createTeamWorkspaceBoard(page, { team: "Phone Team", workspace: "Field", board: "Visits" });
  await page.setViewportSize({ width: 390, height: 844 });

  // The table is gone; the Table view is a list of the board's groups and items.
  const list = page.getByRole("list", { name: "Visits" });
  await expect(list).toBeVisible();
  await expect(page.getByRole("grid")).toHaveCount(0);

  const addItem = list.getByLabel("Add item to Tasks");
  await addItem.fill("Check the van");
  await addItem.press("Enter");
  const row = list.getByRole("button", { name: /Check the van/ });
  await expect(row).toBeVisible();
  // One line a row: 44px, whatever the item has. Polled, because the list draws the row again when the save lands.
  await expect.poll(async () => (await row.boundingBox())?.height).toBe(44);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Nothing on the board page scrolls sideways.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);

  await row.click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByRole("heading", { name: "Check the van" })).toBeVisible();
  const box = await panel.boundingBox();
  if (!box) throw new Error("the item panel is not on screen");
  expect(Math.abs(box.width - 390)).toBeLessThanOrEqual(1);
});
