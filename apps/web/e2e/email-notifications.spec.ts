import { expect, test } from "@playwright/test";
import { createTeam, signInAsNewUser } from "./helpers";

test("an unsubscribe link turns off that kind of email, and Preferences shows it off", async ({ page }) => {
  await signInAsNewUser(page);
  // The test link is for the active team, so the new user needs one first.
  await createTeam(page, "Mail Team");
  const res = await page.request.get("/api/test/unsubscribe-link?kind=mention");
  expect(res.ok()).toBe(true);
  const { url } = (await res.json()) as { url: string };
  await page.goto(url);
  await expect(page.getByText("Stop emails when someone mentions you in Mail Team?")).toBeVisible();
  await page.getByRole("button", { name: "Turn off emails" }).click();
  await expect(page.getByRole("status")).toContainText("Done. You won't get these emails from Mail Team.");
  // The e2e server may run without SMTP_URL: the switches are then disabled, but aria-checked still shows the saved state.
  await page.goto("/settings/preferences");
  await expect(page.getByRole("switch", { name: "Someone mentions me" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("switch", { name: "I'm assigned an item" })).toHaveAttribute("aria-checked", "true");
});
