import { expect, test } from "@playwright/test";
import { createTeam, signInAsNewUser } from "./helpers";

test("sign out from the account menu", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "Account Co");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.goto("/my-work");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("skip link moves focus to the page", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "Skip Co");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main#main")).toBeFocused();
});
