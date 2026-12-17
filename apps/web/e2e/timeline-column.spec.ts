import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, dayButton, signInAsNewUser } from "./helpers";

test("a Timeline cell takes a range from the calendar, shows it in the cell, and clears", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Timeline Cell Team", workspace: "Ops", board: "Launch" });
  const add = page.getByLabel("Add item to Tasks");
  await add.fill("Plan launch");
  await add.press("Enter");
  const row = page.getByRole("row", { name: /Plan launch/ });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // New boards have no Timeline column.
  await page.getByRole("button", { name: "Add column" }).click();
  await page.getByRole("menuitem", { name: "Timeline", exact: true }).click();
  const cell = row.locator('[data-column="Timeline"]');
  await expect(cell).toBeVisible();

  // Start, then end, in the month the calendar opens on; the end-day click saves and closes the picker.
  const month = new Intl.DateTimeFormat("en-US", { month: "short" }).format(new Date());
  await cell.click();
  await expect(page.getByText("Pick a start date")).toBeVisible();
  await page.getByRole("button", { name: dayButton(10) }).click();
  await expect(page.getByText("Pick an end date")).toBeVisible();
  // The picked start is filled before an end is picked, so a wrong day shows at once.
  await expect(page.getByRole("button", { name: dayButton(10) }).locator("..")).toHaveClass(/rounded-l-full/);
  await page.getByRole("button", { name: dayButton(14) }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await expect(cell).toContainText(`${month} 10 – 14`);

  // Clear empties the cell.
  await cell.click();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await expect(cell).not.toContainText(`${month} 10 – 14`);
});
