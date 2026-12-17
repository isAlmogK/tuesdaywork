import { expect, type Page, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

/** The board's view tabs are role="tab", in the "Board views" tab list. */
const viewTab = (page: Page, name: string) => page.getByRole("tablist", { name: "Board views" }).getByRole("tab", { name, exact: true });

/**
 * Today plus `days` (local time): as a bar's label says it ("Saturday, November 28") and as the editor calendar's day
 * button names it (react-day-picker: "Today, Saturday, November 28th, 2026", ", selected" once picked).
 */
function day(days: number) {
  const now = new Date();
  const local = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const iso = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
  const long = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const dayButton = new RegExp(`${long}(st|nd|rd|th), ${local.getFullYear()}`);
  return { long, dayButton };
}

// Dragging is left to the unit tests (timeline/bars, axis); the range is set in the table's Timeline cell.
test("the Timeline view is added from Add view, shows an item's range as a bar, opens it from the bar, and is removed", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Timeline Team", workspace: "Ops", board: "Launch" });
  const add = page.getByLabel("Add item to Tasks");
  await add.fill("Plan launch");
  await add.press("Enter");
  await expect(page.getByRole("row", { name: /Plan launch/ })).toBeVisible();

  // No Timeline tab until Add view → Timeline. New boards have no Timeline column: the view offers to add one.
  await expect(viewTab(page, "Timeline")).toHaveCount(0);
  await page.getByRole("button", { name: "Add view" }).click();
  await page.getByRole("menuitem", { name: "Timeline" }).click();
  await expect(page).toHaveURL(/view=timeline/);
  await expect(viewTab(page, "Timeline")).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Add a Timeline column" }).click();
  await expect(page.getByRole("button", { name: "Timeline column: Timeline" })).toBeVisible();

  // Give the item a range in the table's Timeline cell.
  const start = day(0);
  const end = day(3);
  await viewTab(page, "Table").click();
  await page.getByRole("row", { name: /Plan launch/ }).locator('[data-column="Timeline"]').click();
  // The calendar shows two months, so an end in the next month is in the second one.
  await page.getByRole("button", { name: start.dayButton }).click();
  await page.getByRole("button", { name: end.dayButton }).click();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Back on the Timeline, the item's bar names it and its days (it opens on today).
  await viewTab(page, "Timeline").click();
  const bar = page.getByRole("button", { name: `Plan launch, ${start.long} to ${end.long}`, exact: true });
  await expect(bar).toBeVisible();

  // A click opens the item panel.
  await bar.click();
  await expect(page).toHaveURL(/item=[0-9a-f-]{36}/);
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Plan launch" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  // Remove view asks first, then the tab goes and the table shows; the item and its range stay.
  await page.getByRole("button", { name: "Timeline view menu" }).click();
  await page.getByRole("menuitem", { name: "Remove view" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Remove the Timeline view?" });
  await expect(confirm).toContainText("The items and their dates stay. Anyone can add it again.");
  await confirm.getByRole("button", { name: "Remove view" }).click();

  await expect(viewTab(page, "Timeline")).toHaveCount(0);
  await expect(page).not.toHaveURL(/view=timeline/);
  await expect(viewTab(page, "Table")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("row", { name: /Plan launch/ })).toBeVisible();
  await page.getByRole("button", { name: "Add view" }).click();
  await expect(page.getByRole("menuitem", { name: "Timeline" })).toBeVisible();
});
