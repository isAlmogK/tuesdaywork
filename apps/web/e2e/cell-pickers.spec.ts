import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, dayButton, signInAsNewUser } from "./helpers";

test("a Due date saves on one click; Owner and Dropdown picks save when the picker closes", async ({ page }) => {
  const email = await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Picker Team", workspace: "Ops", board: "Launch" });
  const add = page.getByLabel("Add item to Tasks");
  await add.fill("Plan launch");
  await add.press("Enter");
  const row = page.getByRole("row", { name: /Plan launch/ });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Date: the calendar is open as soon as the cell is, on this month; a day saves and closes the picker.
  const month = new Intl.DateTimeFormat("en-US", { month: "short" }).format(new Date());
  const due = row.locator('[data-column="Due date"]');
  await due.click();
  await page.getByRole("button", { name: dayButton(10) }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(due).toContainText(`${month} 10`);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Owner: picking shows a chip and saves nothing yet; Esc closes and saves.
  const owner = row.locator('[data-column="Owner"]');
  await owner.click();
  await page.getByRole("option", { name: email }).click();
  await expect(page.getByRole("button", { name: /^Remove / })).toBeVisible();
  await expect(owner.locator('[data-slot="avatar"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(owner.locator('[data-slot="avatar"]')).toHaveCount(1);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // The chip's × unpicks; closing saves the empty cell.
  await owner.click();
  await page.getByRole("button", { name: /^Remove / }).click();
  await page.keyboard.press("Escape");
  await expect(owner.locator('[data-slot="avatar"]')).toHaveCount(0);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Dropdown (several options by default, none yet): create two, then Esc saves both at once.
  await page.getByRole("button", { name: "Add column" }).click();
  await page.getByRole("menuitem", { name: "Dropdown", exact: true }).click();
  const dropdown = row.locator('[data-column="Dropdown"]');
  await expect(dropdown).toBeVisible();
  await dropdown.click();
  const find = page.getByPlaceholder("Find or create an option");
  await find.fill("Alpha");
  await page.getByRole("option", { name: /Create .Alpha./ }).click();
  await find.fill("Beta");
  await page.getByRole("option", { name: /Create .Beta./ }).click();
  await page.keyboard.press("Escape");
  await expect(dropdown).toContainText("Alpha");
  await expect(dropdown).toContainText("Beta");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Clicking straight into another cell also closes the picker and saves its picks (cells stop their clicks, which
  // once left the picker open until the next cell replaced it, and the picks were lost).
  await owner.click();
  await page.getByRole("option", { name: email }).click();
  await dropdown.click();
  await expect(owner.locator('[data-slot="avatar"]')).toHaveCount(1);
  await expect(page.getByPlaceholder("Find or create an option")).toBeVisible();
  await page.getByRole("option", { name: "Alpha" }).click();
  await due.click();
  await expect(dropdown).not.toContainText("Alpha");
  await expect(dropdown).toContainText("Beta");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(row.locator('[data-column="Owner"] [data-slot="avatar"]')).toHaveCount(1);
  await expect(row.locator('[data-column="Dropdown"]')).not.toContainText("Alpha");
});
