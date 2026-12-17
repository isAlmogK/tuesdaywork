import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("an owner deletes a workspace from its page after typing its name", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "E2E Team", workspace: "Marketing", board: "Launch" });
  await page.getByRole("link", { name: "Marketing", exact: true }).click();
  await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);

  await page.getByRole("button", { name: "Workspace menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete workspace" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Its 1 board goes with it, with every item and update inside. This can't be undone.");
  const confirm = dialog.getByRole("button", { name: "Delete workspace" });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Type Marketing to confirm").fill("marketing");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Type Marketing to confirm").fill("Marketing");
  await confirm.click();

  await expect(page).toHaveURL(/\/my-work$/);
  await expect(page.getByText("Deleted “Marketing”")).toBeVisible();
  await expect(page.getByRole("link", { name: "Marketing", exact: true })).toHaveCount(0);
});

test("deleting from the sidebar while on one of its boards goes to My Work", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "E2E Team", workspace: "Marketing", board: "Launch" });
  await expect(page).toHaveURL(/\/boards\//);
  await page.getByRole("button", { name: "Marketing workspace menu" }).click();
  await page.getByRole("menuitem", { name: "Delete workspace" }).click();
  const name = page.getByLabel("Type Marketing to confirm");
  await name.fill("Marketing");
  await name.press("Enter");
  await expect(page).toHaveURL(/\/my-work$/);
  await expect(page.getByRole("link", { name: "Marketing", exact: true })).toHaveCount(0);
});

test("a closed workspace stays closed after a reload, even on its own board, and going to one of its boards opens it", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "E2E Team", workspace: "Marketing", board: "Launch" });
  const toggle = page.getByRole("button", { name: "Toggle Marketing" });
  const tree = page.getByRole("list", { name: "Boards and folders in Marketing" });
  // Closed by hand on its own board: a reload keeps it closed.
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(tree).toHaveCount(0);

  // Off its pages, then back to the board from inside the app: it opens, so the board's row is in view.
  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work$/);
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("link", { name: "Marketing", exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(tree.getByRole("link", { name: /Launch/ })).toBeVisible();
});
