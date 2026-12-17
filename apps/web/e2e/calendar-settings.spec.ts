import { expect, test } from "@playwright/test";
import { createTeam, signInAsNewUser } from "./helpers";

// CI has no Google keys, so Settings → Calendar says what the server is missing. The Google flow itself isn't tested.
test("Settings → Calendar says which keys the server needs when Google isn't set up", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "Calendar Settings Team");
  await page.goto("/settings/calendar");
  await expect(page.getByRole("link", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("Google Calendar needs GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TUESDAY_SECRET_KEY on the server.")).toBeVisible();
});
