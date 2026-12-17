import { expect, type Page, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

/** On an open board: adds an item to its first group (Tasks) and makes me its Owner, as my-work.spec.ts does. */
async function addItemAssignedToMe(page: Page, email: string, name: string) {
  const add = page.getByLabel("Add item to Tasks");
  await add.fill(name);
  await add.press("Enter");
  const row = page.getByRole("row", { name: new RegExp(name) });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("save-state")).toHaveText("Saved");

  // The people editor takes several people and saves once when it closes (Esc).
  const owner = row.locator('[data-column="Owner"]');
  await owner.click();
  await page.getByRole("option", { name: email }).click();
  await page.keyboard.press("Escape");
  await expect(owner.locator('[data-slot="avatar"]')).toHaveCount(1);
  await expect(page.getByTestId("save-state")).toHaveText("Saved");
}

/** From the app: creates another team through the team menu (it becomes the active one), then a workspace and board. */
async function createAnotherTeamWorkspaceBoard(page: Page, current: string, names: { team: string; workspace: string; board: string }) {
  const nav = page.getByRole("navigation", { name: "Main" });
  await nav.getByRole("button", { name: `Team: ${current}` }).click();
  await page.getByRole("menuitem", { name: "Create another team" }).click();
  await page.getByRole("dialog").getByLabel("Team name").fill(names.team);
  await page.getByRole("dialog").getByRole("button", { name: "Create team" }).click();
  await expect(page).toHaveURL(/\/my-work/);
  await expect(nav.getByRole("button", { name: `Team: ${names.team}` })).toBeVisible();

  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByPlaceholder("Workspace name").fill(names.workspace);
  await page.getByPlaceholder("Workspace name").press("Enter");
  await page.getByRole("button", { name: `New board in ${names.workspace}` }).click();
  await page.getByPlaceholder("Board name").fill(names.board);
  await page.getByPlaceholder("Board name").press("Enter");
  await expect(page).toHaveURL(/\/boards\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: names.board })).toBeVisible();
}

test("My Work and Inbox cover every team, with a remembered filter", async ({ page }) => {
  const email = await signInAsNewUser(page);
  await createTeamWorkspaceBoard(page, { team: "Harbor", workspace: "Ops", board: "Launch" });
  await addItemAssignedToMe(page, email, "Ship the API");
  await createAnotherTeamWorkspaceBoard(page, "Harbor", { team: "Cedar Dev", workspace: "Side", board: "Site" });
  await addItemAssignedToMe(page, email, "Fix the hero");

  // Cedar Dev is the active team; My Work lists both teams' items.
  await page.goto("/my-work");
  const shipTheApi = page.getByRole("listitem", { name: "Ship the API", exact: true });
  const fixTheHero = page.getByRole("listitem", { name: "Fix the hero", exact: true });
  await expect(shipTheApi).toBeVisible();
  await expect(fixTheHero).toBeVisible();

  // The team filter narrows to one team and is remembered across a reload.
  await page.getByRole("combobox", { name: "Team" }).click();
  await page.getByRole("option", { name: "Cedar Dev" }).click();
  await expect(shipTheApi).toBeHidden();
  await expect(fixTheHero).toBeVisible();
  await page.reload();
  await expect(fixTheHero).toBeVisible();
  await expect(shipTheApi).toBeHidden();

  // The Inbox reads the same filter.
  await page.goto("/inbox");
  await expect(page.getByRole("combobox", { name: "Team" })).toContainText("Cedar Dev");

  // Back to All teams, then mark the Harbor item done while Cedar Dev is the active team.
  await page.goto("/my-work");
  await page.getByRole("combobox", { name: "Team" }).click();
  await page.getByRole("option", { name: "All teams" }).click();
  await expect(shipTheApi).toBeVisible();
  await shipTheApi.getByRole("button", { name: "Mark Ship the API done", exact: true }).click();
  await expect(page.getByText("Done: Ship the API")).toBeVisible();
});
