import { expect, test, type Page } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

const palette = (page: Page) => page.getByRole("dialog", { name: "Search and commands" });
// ⌘K on a Mac, Ctrl+K elsewhere: Playwright's ControlOrMeta picks the platform's key. Waits for the palette's field
// to have focus: keys typed before that would still go to whatever had it (the add row would keep them as a new item).
async function openPalette(page: Page) {
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByPlaceholder("Search boards, items and docs, or run a command")).toBeFocused();
}

test("⌘K finds a board, an item and a command", async ({ page }) => {
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Palette Team", workspace: "Studio", board: "Launch plan" });

  // A board, from another page.
  await page.goto("/my-work");
  await openPalette(page);
  await expect(palette(page)).toBeVisible();
  await page.keyboard.type("Launch pl");
  await expect(palette(page).getByRole("option", { name: /Launch plan/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${new URL(boardUrl).pathname}(\\?|$)`));
  await expect(palette(page)).toBeHidden();

  // An item: its row arrives after the search, and Enter opens its panel.
  const addItem = page.getByLabel("Add item to Tasks");
  await addItem.fill("Write palette post");
  await addItem.press("Enter");
  await expect(page.getByRole("row", { name: /Write palette post/ })).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  // ⌘K works while typing too: focus is still in the add row.
  await openPalette(page);
  await page.keyboard.type("palette post");
  const itemRow = palette(page).getByRole("option", { name: /Write palette post/ });
  await expect(itemRow).toBeVisible();
  // Items is the only group that matches, so its first row is the highlighted one.
  await expect(itemRow).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\?item=/);
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Write palette post" })).toBeVisible();
  await page.keyboard.press("Escape");

  // A command.
  await openPalette(page);
  await page.keyboard.type("inbox");
  await expect(palette(page).getByRole("option", { name: "Go to Inbox" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/inbox$/);
});

test("⌘K takes focus again while the palette is still closing", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Palette Team", workspace: "Studio", board: "Launch plan" });
  const addItem = page.getByLabel("Add item to Tasks");
  await addItem.fill("Write palette post");
  await addItem.press("Enter");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  // A slow fade, so the item opens and takes focus before the palette is gone, as it does on a fast machine.
  await page.addStyleTag({ content: "[data-slot=dialog-content][data-state=closed] { animation-duration: 3s !important; }" });

  await openPalette(page);
  await page.keyboard.type("palette post");
  await expect(palette(page).getByRole("option", { name: /Write palette post/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog").getByRole("heading", { name: "Write palette post" })).toBeVisible();
  await page.keyboard.press("Escape");
  await openPalette(page);
});

test("the sidebar's Search row opens the palette, and Escape closes it", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Palette Team", workspace: "Studio", board: "Roadmap" });

  await page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Search", exact: true }).click();
  await expect(palette(page)).toBeVisible();
  await expect(page.getByPlaceholder("Search boards, items and docs, or run a command")).toBeFocused();
  await expect(palette(page).getByRole("option", { name: "New task" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette(page)).toBeHidden();
});
