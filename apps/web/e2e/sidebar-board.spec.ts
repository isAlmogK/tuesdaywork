import { expect, type Page, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

/** The board's view tabs (Table, Kanban, Form) are role="tab", in the "Board views" tab list. */
const viewTab = (page: Page, name: string) => page.getByRole("tablist", { name: "Board views" }).getByRole("tab", { name, exact: true });

// Dragging in the sidebar is hard to drive reliably, so these use the row menus, which do the same moves.
test("a board moves into a folder from its sidebar menu and stays there after a reload", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Folder Team", workspace: "Ops", board: "Launch" });
  const nav = page.getByRole("navigation", { name: "Main" });

  // A folder from the sidebar.
  await nav.getByRole("button", { name: "Add doc or folder to Ops" }).click();
  await page.getByRole("menuitem", { name: "New folder" }).click();
  await page.getByPlaceholder("Folder name").fill("Plans");
  await page.getByPlaceholder("Folder name").press("Enter");
  await expect(nav.getByRole("link", { name: "Plans", exact: true })).toBeVisible();

  // Move to folder… lists "Top of the workspace" (where the board is now, checked) and the folders.
  await nav.getByRole("button", { name: "Launch board menu" }).click();
  await page.getByRole("menuitem", { name: "Move to folder…" }).click();
  const move = page.getByRole("dialog", { name: "Move “Launch”" });
  const folders = move.getByRole("list", { name: "Folders" });
  await expect(folders.getByRole("button", { name: "Top of the workspace" })).toHaveAttribute("aria-current", "true");
  await folders.getByRole("button", { name: "Plans" }).click();
  await expect(move).toBeHidden();

  // The folder opens to show it; after a reload the folder around the open board starts open, and the board is in it.
  await expect(nav.getByRole("button", { name: "Toggle Plans" })).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Launch", exact: true })).toBeVisible();
  await page.reload();
  await expect(nav.getByRole("button", { name: "Toggle Plans" })).toHaveAttribute("aria-expanded", "true");
  await nav.getByRole("button", { name: "Launch board menu" }).click();
  await page.getByRole("menuitem", { name: "Move to folder…" }).click();
  await expect(move.getByRole("list", { name: "Folders" }).getByRole("button", { name: "Plans" })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect(move).toBeHidden();
});

test("Delete board asks first, leaves the board for My Work, and Undo brings it back", async ({ page }) => {
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Delete Team", workspace: "Ops", board: "Launch" });
  const nav = page.getByRole("navigation", { name: "Main" });

  const add = page.getByLabel("Add item to Tasks");
  await add.fill("Write launch post");
  await add.press("Enter");
  await expect(page.getByRole("row", { name: /Write launch post/ })).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  await nav.getByRole("button", { name: "Launch board menu" }).click();
  await page.getByRole("menuitem", { name: "Delete board" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete “Launch”?" });
  // The count loads when the confirm opens.
  await expect(confirm).toContainText("Its 1 item, groups, columns, updates and files go with it. You can undo this right after.");
  await confirm.getByRole("button", { name: "Delete board" }).click();

  await expect(page).toHaveURL(/\/my-work/);
  await expect(page.getByText("Deleted “Launch”")).toBeVisible();
  await expect(nav.getByRole("link", { name: "Launch", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(nav.getByRole("link", { name: "Launch", exact: true })).toBeVisible();
  await nav.getByRole("link", { name: "Launch", exact: true }).click();
  await expect(page).toHaveURL(boardUrl);
  await expect(page.getByRole("heading", { name: "Launch" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Write launch post/ })).toBeVisible();
});

test("Delete folder in the sidebar asks first, takes its board, leaves for the workspace page, and Undo brings both back", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Folder Delete Team", workspace: "Ops", board: "Launch" });
  const nav = page.getByRole("navigation", { name: "Main" });

  await nav.getByRole("button", { name: "Add doc or folder to Ops" }).click();
  await page.getByRole("menuitem", { name: "New folder" }).click();
  await page.getByPlaceholder("Folder name").fill("Plans");
  await page.getByPlaceholder("Folder name").press("Enter");
  await nav.getByRole("button", { name: "Launch board menu" }).click();
  await page.getByRole("menuitem", { name: "Move to folder…" }).click();
  await page.getByRole("dialog", { name: "Move “Launch”" }).getByRole("list", { name: "Folders" }).getByRole("button", { name: "Plans" }).click();
  await expect(nav.getByRole("button", { name: "Toggle Plans" })).toHaveAttribute("aria-expanded", "true");

  // Still on the Launch board, which is inside the folder.
  await nav.getByRole("button", { name: "Plans folder menu" }).click();
  await page.getByRole("menuitem", { name: "Delete folder" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete “Plans”?" });
  await expect(confirm).toContainText("Its 1 board goes with it. You can undo this right after.");
  await confirm.getByRole("button", { name: "Delete folder" }).click();

  await expect(page).toHaveURL(/\/workspaces\//);
  await expect(page.getByText("Deleted “Plans”")).toBeVisible();
  await expect(nav.getByRole("link", { name: "Plans", exact: true })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Launch", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(nav.getByRole("link", { name: "Plans", exact: true })).toBeVisible();
  // The sidebar still has Plans open from the move, so it comes back open with its board.
  await expect(nav.getByRole("button", { name: "Toggle Plans" })).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Launch", exact: true })).toBeVisible();
});

test("a board has no Form tab until Add view → Form, and Delete form takes it away again", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Form Team", workspace: "Sales", board: "Demo Request" });

  await expect(viewTab(page, "Table")).toBeVisible();
  await expect(viewTab(page, "Form")).toHaveCount(0);
  await page.getByRole("button", { name: "Add view" }).click();
  await page.getByRole("menuitem", { name: "Form" }).click();
  await expect(page).toHaveURL(/view=form/);
  await expect(page).toHaveURL(/form=[0-9a-f-]{36}/);
  await expect(viewTab(page, "Form")).toHaveAttribute("aria-selected", "true");
  // Add view no longer offers Form (Calendar is still there). The first menu must be gone: while it fades out, it takes
  // focus back to its button, which closes a menu opened in the meantime.
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("button", { name: "Add view" }).click();
  await expect(page.getByRole("menuitem", { name: "Calendar" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Form" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Form menu" }).click();
  await page.getByRole("menuitem", { name: "Delete form" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete this form?" });
  await expect(confirm).toContainText("Its link stops working. Answers already on the board stay.");
  await confirm.getByRole("button", { name: "Delete form" }).click();

  // Back on the Table view, with Form offered in Add view again in place of the Form tab.
  await expect(page.getByText("Form deleted")).toBeVisible();
  await expect(page).not.toHaveURL(/view=form/);
  await expect(viewTab(page, "Table")).toHaveAttribute("aria-selected", "true");
  await expect(viewTab(page, "Form")).toHaveCount(0);
  await page.getByRole("button", { name: "Add view" }).click();
  await expect(page.getByRole("menuitem", { name: "Form" })).toBeVisible();
});
