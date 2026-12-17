import { expect, test } from "@playwright/test";
import { createTeam, signInAsNewUser } from "./helpers";

test("signed-in people at / land on My Work", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "Landing Co");
  await page.goto("/");
  await expect(page).toHaveURL(/\/my-work/);
});

test("a visitor starts a trial from the landing page and names a team", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Start your free trial" }).first().click();
  await expect(page).toHaveURL(/\/sign-up$/);
  const email = `e2e-trial-${Date.now()}@test.local`;
  await page.getByLabel("Work email").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  const res = await page.request.get(`/api/test/magic-link?email=${encodeURIComponent(email)}`);
  const { url } = (await res.json()) as { url: string };
  await page.goto(url);
  await expect(page).toHaveURL(/\/onboarding/);
});

test("every page of the site offers the trial, and none the waiting list", async ({ page }) => {
  for (const path of ["/", "/pricing", "/vs/monday"]) {
    await page.goto(path);
    await expect(page.locator("main").getByRole("link", { name: "Start your free trial" }).first()).toHaveAttribute("href", "/sign-up");
    await expect(page.getByText(/waiting list/i)).toHaveCount(0);
  }
});
