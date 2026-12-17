import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("a workspace's name opens its page, whose board rows show the status bar", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "E2E Team", workspace: "Marketing", board: "Launch" });
  const addItem = page.getByLabel("Add item to Tasks");
  await addItem.fill("Write launch post");
  await addItem.press("Enter");
  await expect(page.getByRole("row", { name: /Write launch post/ })).toBeVisible();

  await page.getByRole("link", { name: "Marketing", exact: true }).click();
  await expect(page).toHaveURL(/\/workspaces\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Marketing" })).toBeVisible();
  // exact: the sidebar's "Boards and folders in Marketing" list also matches "Boards" as a substring.
  const boards = page.getByRole("list", { name: "Boards", exact: true });
  await expect(boards.getByRole("link", { name: /Launch/ })).toContainText("1 item");
  await expect(boards.getByRole("img", { name: "Status: 1 without status" })).toBeVisible();
});

test("double-clicking the name still renames the workspace", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "E2E Team", workspace: "Marketing", board: "Launch" });
  await page.getByTitle("Marketing (double-click to rename)").dblclick();
  const input = page.getByRole("textbox", { name: "Workspace name" });
  await input.fill("Growth");
  await input.press("Enter");
  await expect(page.getByRole("link", { name: "Growth", exact: true })).toBeVisible();
});

test("an empty workspace offers New board", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "E2E Team", workspace: "Marketing", board: "Launch" });
  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByPlaceholder("Workspace name").fill("Empty");
  await page.getByPlaceholder("Workspace name").press("Enter");
  await page.getByRole("link", { name: "Empty", exact: true }).click();
  await expect(page.getByText("Nothing in this workspace yet.")).toBeVisible();
  // The header's primary New board and the empty state's outline one; the sidebar's is "New board in Empty".
  await page.getByRole("button", { name: "New board", exact: true }).last().click();
  await expect(page).toHaveURL(/\/boards\/[0-9a-f-]{36}/);
});

test("the workspace page sums its boards in one line and shows each folder as a group", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "E2E Team", workspace: "Marketing", board: "Launch" });
  const addItem = page.getByLabel("Add item to Tasks");
  await addItem.fill("Write launch post");
  await addItem.press("Enter");
  await expect(page.getByRole("row", { name: /Write launch post/ })).toBeVisible();

  await page.getByRole("link", { name: "Marketing", exact: true }).click();
  await expect(page.getByText("1 item in 1 board")).toBeVisible();
  await expect(page.getByRole("img", { name: "0% done" })).toBeVisible();
  // The new board's item shows in Recent activity.
  await expect(page.getByRole("list", { name: "Recent activity" })).toContainText("created Write launch post");

  await page.getByRole("button", { name: "New folder" }).click();
  await page.getByPlaceholder("Folder name").fill("Plans");
  await page.getByPlaceholder("Folder name").press("Enter");
  const heading = page.getByRole("heading", { name: "Plans" });
  await expect(heading.getByRole("link")).toHaveAttribute("href", /\/folders\/[0-9a-f-]{36}$/);
  await expect(page.getByText("No boards or docs")).toBeVisible();

  // One column: the contents, then Recent activity below them.
  const top = async (name: string) => (await page.getByRole("heading", { name, exact: true }).boundingBox())!.y;
  expect(await top("Boards")).toBeLessThan(await top("Plans"));
  expect(await top("Plans")).toBeLessThan(await top("Recent activity"));

  // A folder's docs show under its heading too.
  await heading.getByRole("link").click();
  await page.getByRole("button", { name: "New doc" }).click();
  await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}/);
  await page.getByRole("link", { name: "Marketing", exact: true }).click();
  await expect(page.getByRole("list", { name: "Docs in Plans" }).getByRole("link", { name: "Untitled" })).toBeVisible();
  await expect(page.getByText("No boards or docs")).toHaveCount(0);
});
