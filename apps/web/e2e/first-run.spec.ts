import { expect, test } from "@playwright/test";
import { createTeam, signInAsNewUser } from "./helpers";

test("a new team starts on the first-run screen, and the sample board lands on its board and in My Work", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "First Run Co");

  // My Work with no workspaces: three ways in, and an empty board under them.
  const first = page.getByRole("heading", { name: "Start your first board" });
  await expect(first).toBeVisible();
  await expect(page.getByRole("button", { name: "Import from monday" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start with a sample board" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect your AI" })).toHaveAttribute("href", "/settings/connect");
  await expect(page.getByRole("button", { name: "Start with an empty board" })).toBeVisible();

  await page.getByRole("button", { name: "Start with a sample board" }).click();
  await expect(page).toHaveURL(/\/boards\/[0-9a-f-]{36}/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Product launch (sample)" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Write the launch announcement/ })).toBeVisible();
  // The sidebar shows the new workspace.
  await expect(page.getByRole("navigation", { name: "Main" }).getByText("Getting started")).toBeVisible();

  // Back on My Work: the sample's tasks are assigned to me, and the first-run screen is gone for good.
  await page.goto("/my-work");
  await expect(page.getByRole("listitem", { name: "Write the launch announcement", exact: true })).toBeVisible();
  await expect(first).toBeHidden();
});

test("the first-run screen leaves the sidebar's New workspace working", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "Sidebar Run Co");
  await expect(page.getByRole("heading", { name: "Start your first board" })).toBeVisible();

  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByPlaceholder("Workspace name").fill("Ops");
  await page.getByPlaceholder("Workspace name").press("Enter");
  await page.getByRole("button", { name: "New board in Ops" }).click();
  await page.getByPlaceholder("Board name").fill("Roadmap");
  await page.getByPlaceholder("Board name").press("Enter");
  await expect(page).toHaveURL(/\/boards\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: "Roadmap" })).toBeVisible();

  // With a workspace, My Work is back to its usual empty state.
  await page.goto("/my-work");
  await expect(page.getByText("Nothing due.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Start your first board" })).toBeHidden();
});
