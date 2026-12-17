import { expect, test } from "@playwright/test";
import { createTeamWorkspaceBoard, signInAsNewUser } from "./helpers";

test("a 5,000-item board shows its first rows in under a second", async ({ page }) => {
  test.setTimeout(300_000);
  await signInAsNewUser(page);
  const boardUrl = await createTeamWorkspaceBoard(page, { team: "Perf Team", workspace: "Load", board: "Five thousand" });
  const boardId = new URL(boardUrl).pathname.split("/").pop() ?? "";
  // Seeding creates the items one by one and takes about a minute, longer than the 30 s request default.
  const seeded = await page.request.post("/api/test/seed", { data: { boardId, count: 5000 }, timeout: 240_000 });
  expect(seeded.ok()).toBe(true);
  expect(await seeded.json()).toEqual({ created: 5000 });

  await page.goto(boardUrl);
  await expect(page.getByRole("row", { name: /Seeded item 1\b/ }).first()).toBeVisible();
  const renderedAt = await page.evaluate(() => performance.getEntriesByName("board-rows-rendered")[0]?.startTime ?? Number.POSITIVE_INFINITY);
  console.log(`5,000-item board: first rows rendered after ${Math.round(renderedAt)} ms`);
  // The product target is under 1 second. Shared GitHub runners are slower and noisier than a laptop, so CI
  // only fails on a clear regression (2.5 s); the logged number is what to track against the 1 s target.
  expect(renderedAt).toBeLessThan(process.env.CI ? 2500 : 1000);
  // Virtualized: only on-screen rows exist in the DOM.
  expect(await page.getByRole("row").count()).toBeLessThan(150);
});
