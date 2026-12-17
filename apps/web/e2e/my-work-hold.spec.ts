import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("a task added with New task shows under Without a date, and an On hold status moves it to the On hold section", async ({ page }) => {
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Hold Team", workspace: "Ops", board: "Launch" });

  // A new board's Status labels are To Do, In Progress, Stuck, Backlog and Done, so add "On hold" in the Status settings. With no
  // holdLabelIds saved, the default names count as on hold (holdLabelIds in packages/core/src/my-work/assignment.ts).
  await page.getByRole("button", { name: "Status column menu" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  const settings = page.getByRole("dialog", { name: "Status settings" });
  await settings.getByLabel("New label name").fill("On hold");
  await settings.getByLabel("New label name").press("Enter");
  await expect(settings.getByLabel("Rename On hold")).toBeVisible();
  // Both checklists list every label, so look inside "Counts as on hold".
  await expect(settings.getByRole("group", { name: "Counts as on hold" }).getByRole("checkbox", { name: "On hold" })).toBeChecked();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
  // The Close button, not Escape: Escape goes to whichever field has focus, and the new-label field can keep it.
  await settings.getByRole("button", { name: "Close", exact: true }).click();
  await expect(settings).toHaveCount(0);

  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);

  // New task: plain words, the board from the combobox; I start in the board's People column, so I'm assigned.
  await page.getByRole("button", { name: "New task", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New task" });
  await dialog.getByLabel("Task name", { exact: true }).fill("Write launch post");
  await dialog.getByRole("combobox", { name: "Board" }).click();
  await page.getByRole("option", { name: "Ops / Launch" }).click();
  // The compact picker shows the board's own name.
  await expect(dialog.getByRole("combobox", { name: "Board" })).toHaveText("Launch");
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByText(/Added "Write launch post" to Launch/)).toBeVisible();
  await expect(page.getByText(/not assigned to you/)).toHaveCount(0);
  await expect(dialog).toHaveCount(0);

  // No date and no priority: it scores 0, so it is under Without a date, not in Focus.
  const noDate = page.getByRole("list", { name: "Without a date" }).getByRole("listitem", { name: "Write launch post" });
  await expect(noDate).toBeVisible();

  // Status On hold, set on the board.
  await page.goto(boardUrl);
  const row = page.getByRole("row", { name: /Write launch post/ });
  await expect(row).toBeVisible();
  const status = row.locator('[data-column="Status"]');
  await status.click();
  await page.getByRole("option", { name: "On hold", exact: true }).click();
  await expect(status).toHaveText("On hold");
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  await page.getByRole("link", { name: "My Work", exact: true }).click();
  await expect(page).toHaveURL(/\/my-work/);

  // On hold is collapsed by default; its title opens it. The item is no longer under Without a date.
  const holdToggle = page.getByRole("button", { name: /^On hold/ });
  await expect(holdToggle).toHaveAttribute("aria-expanded", "false");
  await holdToggle.click();
  await expect(holdToggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("list", { name: "On hold" }).getByRole("listitem", { name: "Write launch post" })).toBeVisible();
  await expect(noDate).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Focus" }).getByRole("listitem", { name: "Write launch post" })).toHaveCount(0);
});
