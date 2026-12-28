import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("a Markdown file in a folder opens in the viewer, is edited, and the save is undone", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Viewer Team", workspace: "Ops", board: "Launch" });
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("button", { name: "Add doc or folder to Ops" }).click();
  await page.getByRole("menuitem", { name: "New folder" }).click();
  await page.getByPlaceholder("Folder name").fill("Plans");
  await page.getByPlaceholder("Folder name").press("Enter");
  await nav.getByRole("link", { name: "Plans", exact: true }).click();
  await expect(page).toHaveURL(/\/folders\/[0-9a-f-]{36}/);

  await page.getByLabel("Upload files").setInputFiles({ name: "plan.md", mimeType: "", buffer: Buffer.from("# Launch plan\n\nFirst draft.\n") });
  const listed = page.getByRole("main").getByRole("link", { name: /plan\.md/ });
  await listed.click();
  const viewer = page.getByRole("dialog", { name: "plan.md" });
  await expect(viewer.getByRole("heading", { name: "Launch plan" })).toBeVisible();
  await expect(page).toHaveURL(/\?file=[0-9a-f-]{36}/);

  // Edit the source and save with the button.
  await viewer.getByRole("button", { name: "Edit" }).click();
  await viewer.getByRole("button", { name: "Markdown", exact: true }).click();
  await viewer.getByLabel("File source").fill("# Launch plan\n\nSecond draft.\n");
  await viewer.getByRole("button", { name: "Save", exact: true }).click();
  await expect(viewer.getByText("Second draft.")).toBeVisible();

  // The message's Undo works while the viewer is open.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(viewer.getByText("First draft.")).toBeVisible();

  // Unsaved changes are kept unless they are discarded.
  await viewer.getByRole("button", { name: "Edit" }).click();
  await viewer.getByRole("button", { name: "Markdown", exact: true }).click();
  await viewer.getByLabel("File source").fill("Third draft.\n");
  await page.goBack();
  const ask = page.getByRole("alertdialog", { name: "Discard your changes?" });
  await ask.getByRole("button", { name: "Keep editing" }).click();
  await expect(viewer.getByLabel("File source")).toHaveValue("Third draft.\n");
  await page.keyboard.press("ControlOrMeta+s");
  await expect(viewer.getByText("Third draft.")).toBeVisible();

  // The link opens the saved file after a reload, and closing leaves the folder.
  await page.reload();
  await expect(viewer.getByText("Third draft.")).toBeVisible();
  await viewer.getByRole("button", { name: "Close" }).click();
  await expect(viewer).toBeHidden();
  await expect(page).toHaveURL(/\/folders\/[0-9a-f-]{36}$/);
});
