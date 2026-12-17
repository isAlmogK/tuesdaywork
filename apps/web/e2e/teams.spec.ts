import { expect, test } from "@playwright/test";
import { createTeam, signInAsNewUser } from "./helpers";

test("rename the team, create another from the team menu, and switch back", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "First Team");
  const nav = page.getByRole("navigation", { name: "Main" });

  // Settings → Team: the new name shows in the sidebar's team menu.
  await page.goto("/settings/team");
  await page.getByLabel("Team name").fill("Renamed Team");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(nav.getByRole("button", { name: "Team: Renamed Team" })).toBeVisible();

  // Create another team: it becomes the active one and opens on My Work.
  await nav.getByRole("button", { name: "Team: Renamed Team" }).click();
  await page.getByRole("menuitem", { name: "Create another team" }).click();
  await page.getByRole("dialog").getByLabel("Team name").fill("Second Team");
  await page.getByRole("dialog").getByRole("button", { name: "Create team" }).click();
  await expect(page).toHaveURL(/\/my-work/);
  await expect(nav.getByRole("button", { name: "Team: Second Team" })).toBeVisible();

  // Switch back through the menu.
  await nav.getByRole("button", { name: "Team: Second Team" }).click();
  await page.getByRole("menuitem", { name: "Renamed Team" }).click();
  await expect(nav.getByRole("button", { name: "Team: Renamed Team" })).toBeVisible();

  // The only owner can't leave.
  await page.goto("/settings/members");
  await expect(page.getByText("You're this team's only owner, so you can't leave it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave team" })).toHaveCount(0);
});
