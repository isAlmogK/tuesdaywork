import { expect, type Page, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

/** The board's view tabs are role="tab", in the "Board views" tab list. */
const viewTab = (page: Page, name: string) => page.getByRole("tablist", { name: "Board views" }).getByRole("tab", { name, exact: true });

/** Today as the app writes it (local time, YYYY-MM-DD), and the two ways the Calendar names a day. */
function today() {
  const now = new Date();
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const date = new Date(`${iso}T00:00:00Z`);
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(date);
  return {
    // The day's "+" ("Saturday 28 November") and a chip's screen-reader day ("Saturday, November 28").
    name: `${part({ weekday: "long" })} ${date.getUTCDate()} ${part({ month: "long" })}`,
    long: part({ weekday: "long", month: "long", day: "numeric" }),
  };
}

// Dragging is left to the unit tests (calendar/moves, place); this goes through the day's "+" and the chip's click.
test("the Calendar view is added from Add view, takes an item on a day, opens it from its chip, and is removed", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Calendar Team", workspace: "Ops", board: "Launch" });

  // No Calendar tab until Add view → Calendar.
  await expect(viewTab(page, "Calendar")).toHaveCount(0);
  await page.getByRole("button", { name: "Add view" }).click();
  await page.getByRole("menuitem", { name: "Calendar" }).click();
  await expect(page).toHaveURL(/view=calendar/);
  await expect(viewTab(page, "Calendar")).toHaveAttribute("aria-selected", "true");
  // New boards have a Due date column, which the Calendar shows.
  await expect(page.getByRole("button", { name: "Date column: Due date" })).toBeVisible();

  // Today's "+" opens an inline field; Enter adds the item with today as its Due date.
  const day = today();
  await page.getByRole("button", { name: `Add item on ${day.name}` }).click();
  const add = page.getByRole("textbox", { name: `Add item on ${day.name}`, exact: true });
  await add.fill("Write launch post");
  await add.press("Enter");
  await page.keyboard.press("Escape");

  const chip = page.getByRole("button", { name: `Write launch post, ${day.long}`, exact: true });
  await expect(chip).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // The view and the date are saved: after a reload the chip is still on today.
  await page.reload();
  await expect(viewTab(page, "Calendar")).toHaveAttribute("aria-selected", "true");
  await expect(chip).toBeVisible();

  // A click opens the item panel.
  await chip.click();
  await expect(page).toHaveURL(/item=[0-9a-f-]{36}/);
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Write launch post" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  // Remove view asks first, then the tab goes and the table shows; the item stays.
  await page.getByRole("button", { name: "Calendar view menu" }).click();
  await page.getByRole("menuitem", { name: "Remove view" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Remove the Calendar view?" });
  await expect(confirm).toContainText("The items and their dates stay. Anyone can add it again.");
  await confirm.getByRole("button", { name: "Remove view" }).click();

  await expect(viewTab(page, "Calendar")).toHaveCount(0);
  await expect(page).not.toHaveURL(/view=calendar/);
  await expect(viewTab(page, "Table")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("row", { name: /Write launch post/ })).toBeVisible();
  await page.getByRole("button", { name: "Add view" }).click();
  await expect(page.getByRole("menuitem", { name: "Calendar" })).toBeVisible();
});
