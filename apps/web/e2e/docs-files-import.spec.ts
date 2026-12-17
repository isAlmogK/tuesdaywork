import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("a folder with a doc that links an item, a file in a Files cell, and a small CSV import", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Docs Team", workspace: "Ops", board: "Launch" });
  const nav = page.getByRole("navigation", { name: "Main" });

  // An item to link from the doc.
  const add = page.getByLabel("Add item to Tasks");
  await add.fill("Write launch post");
  await add.press("Enter");
  const row = page.getByRole("row", { name: /Write launch post/ });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // A Files column (new boards have none); a file uploaded into the item's cell shows in the cell as a link named
  // after it. The editor is a portaled popover, so the link inside the cell is the cell's own chip.
  await page.getByRole("button", { name: "Add column" }).click();
  await page.getByRole("menuitem", { name: "Files", exact: true }).click();
  const filesCell = row.locator('[data-column="Files"]');
  await expect(filesCell).toBeVisible();
  await filesCell.click();
  await page.getByLabel("Upload files").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("launch notes") });
  await expect(filesCell.getByRole("link", { name: "notes.txt" })).toBeVisible();
  await page.keyboard.press("Escape");

  // A folder from the sidebar, then a doc in it.
  await nav.getByRole("button", { name: "Add doc or folder to Ops" }).click();
  await page.getByRole("menuitem", { name: "New folder" }).click();
  await page.getByPlaceholder("Folder name").fill("Plans");
  await page.getByPlaceholder("Folder name").press("Enter");
  await nav.getByRole("link", { name: "Plans", exact: true }).click();
  await expect(page).toHaveURL(/\/folders\/[0-9a-f-]{36}/);
  await page.getByRole("button", { name: "New doc" }).click();
  await expect(page).toHaveURL(/\/docs\/[0-9a-f-]{36}/);

  // Live mode (the default): typing @ searches items; picking one inserts an item link, shown as a chip.
  const body = page.getByLabel("Doc body");
  await body.click();
  await body.pressSequentially("Launch plan for @Write");
  await page.getByRole("listbox", { name: "Link an item" }).getByRole("option", { name: "Write launch post" }).click();
  await expect(body.getByTestId("item-chip")).toContainText("Write launch post");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // Markdown mode shows the source: the chip is a tuesday://item link.
  const linkSource = /Launch plan for \[Write launch post\]\(tuesday:\/\/item\/[0-9a-f-]{36}\)/;
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await expect(page.getByLabel("Doc source")).toHaveValue(linkSource);

  // It persisted, and the mode is remembered.
  await page.reload();
  await expect(page.getByLabel("Doc source")).toHaveValue(linkSource);
  await page.getByRole("button", { name: "Live", exact: true }).click();
  await expect(page.getByLabel("Doc body").getByTestId("item-chip")).toContainText("Write launch post");

  // Settings → Import: a small CSV becomes a new board. The user created the team, so they are an admin and see the tab.
  await nav.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Import", exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/import/);
  await page.getByLabel("Choose a file").setInputFiles({
    name: "roadmap.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Task,Status,Due\nPlan,Working on it,2026-12-01\nBuild,Working on it,2026-12-05\nShip,Done,2026-12-10\n"),
  });
  await expect(page.getByRole("region", { name: "Preview" })).toContainText("3 items in 1 group");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByText("Import finished")).toBeVisible();
  await page.getByRole("link", { name: "Open roadmap" }).click();
  await expect(page.getByRole("heading", { name: "roadmap" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Build/ })).toBeVisible();
});
