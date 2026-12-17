import { expect, type Locator, type Page } from "@playwright/test";

/** Signs in a fresh user through the test-only magic-link capture and lands on /onboarding. */
export async function signInAsNewUser(page: Page): Promise<string> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.local`;
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  // The server turns Better Auth's rate limiter off when TUESDAY_E2E=1 (lib/core.ts), so every spec can sign in
  // a fresh user without waiting out the magic-link limit.
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  const res = await page.request.get(`/api/test/magic-link?email=${encodeURIComponent(email)}`);
  expect(res.ok()).toBe(true);
  const { url } = (await res.json()) as { url: string | null };
  if (!url) throw new Error(`no magic link captured for ${email}`);
  await page.goto(url);
  await expect(page).toHaveURL(/\/onboarding/);
  return email;
}

/** From /onboarding: names the new team and lands on My Work. */
export async function createTeam(page: Page, name: string): Promise<void> {
  await page.getByLabel("Team name").fill(name);
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page).toHaveURL(/\/my-work/);
}

/** From /onboarding: creates a team, a workspace and a board, and returns the board URL. */
export async function createTeamWorkspaceBoard(page: Page, names: { team: string; workspace: string; board: string }): Promise<string> {
  await createTeam(page, names.team);

  await page.getByRole("button", { name: "New workspace" }).click();
  await page.getByPlaceholder("Workspace name").fill(names.workspace);
  await page.getByPlaceholder("Workspace name").press("Enter");

  // The button is transparent until hover; Playwright still treats it as visible and hovers before clicking.
  await page.getByRole("button", { name: `New board in ${names.workspace}` }).click();
  await page.getByPlaceholder("Board name").fill(names.board);
  await page.getByPlaceholder("Board name").press("Enter");
  await expect(page).toHaveURL(/\/boards\/[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: names.board })).toBeVisible();
  return page.url();
}

/**
 * Picks an option in a Combobox (an automation blank): opens the combobox labelled `label` inside `scope`, then clicks
 * the option. The list renders in a portal, so the option is looked up on the page, not in the scope.
 */
export async function pickOption(scope: Locator | Page, label: string, option: string): Promise<void> {
  const page = "page" in scope ? scope.page() : scope;
  // The accessible name is "<label>: <current value>", so match the label as a prefix.
  const name = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: `);
  await scope.getByRole("combobox", { name }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

/**
 * A day of the current month as react-day-picker names its button ("Thursday, December 10th, 2026", with "Today, "
 * before it and ", selected" after it when they apply). The calendar opens on this month when the cell is empty.
 */
export function dayButton(day: number): RegExp {
  const now = new Date();
  const month = new Intl.DateTimeFormat("en-US", { month: "long" }).format(now);
  const suffix = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
  return new RegExp(`${month} ${day}${suffix}, ${now.getFullYear()}`);
}

/**
 * Settings → AI keys: saves any text as the team's Anthropic key. The server runs with TUESDAY_E2E=1, so lib/test-ai.ts reads
 * replies by their words and accepts every key; nothing reaches Anthropic.
 */
export async function saveTeamAiKey(page: Page): Promise<void> {
  await page.goto("/settings/ai");
  await page.getByLabel("Anthropic API key").fill("sk-ant-e2e-test-key");
  await page.getByRole("button", { name: "Save and test" }).click();
  await expect(page.getByText("ends in")).toContainText("-key");
}
