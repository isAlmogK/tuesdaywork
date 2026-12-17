import { expect, test } from "@playwright/test";
import { createTeam, signInAsNewUser } from "./helpers";

test("old Tokens links land on Connected apps, and the Claude guide warns about a local address", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "Connect Team");
  await page.goto("/settings/tokens");
  await expect(page).toHaveURL(/\/settings\/connect$/);
  await expect(page.getByRole("link", { name: "Connected apps" })).toHaveAttribute("aria-current", "page");

  const cards = page.getByRole("list", { name: "Connectors" });
  await expect(cards.getByRole("listitem")).toHaveCount(6);
  await cards.getByRole("link", { name: /^Claude Web/ }).click();
  await expect(page).toHaveURL(/app=claude$/);
  const panel = page.getByRole("dialog", { name: "Connect Claude" });
  await expect(panel.getByRole("note")).toContainText("needs a public HTTPS address");
  await expect(panel.getByLabel("Server URL", { exact: true })).toHaveText(/\/mcp$/);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/settings\/connect$/);

  await cards.getByRole("link", { name: /^Codex/ }).click();
  await expect(page.getByRole("dialog", { name: "Connect Codex" }).getByLabel("Add Tuesday to Codex", { exact: true })).toContainText("codex mcp add tuesday --url");
});

test("the Claude Code guide sees the first call, then the token is revoked and removed from the list", async ({ page }) => {
  await signInAsNewUser(page);
  await createTeam(page, "Check Team");
  await page.goto("/settings/connect?app=claude-code");
  await expect(page.getByLabel("Add Tuesday to Claude Code", { exact: true })).toContainText("claude mcp add --transport http --scope user tuesday http");
  // Scoped to the guide: toasts elsewhere on the page can also be live regions.
  await expect(page.getByRole("region", { name: "Setup steps" }).getByRole("status")).toContainText("Waiting for the first call from Claude Code");
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Create a token" }).click();
  const steps = page.getByRole("dialog", { name: "Create a personal token" }).getByRole("region", { name: "Setup steps" });
  await steps.getByLabel("Token name").fill("e2e laptop");
  await steps.getByRole("button", { name: "Create token" }).click();
  const created = steps.getByRole("region", { name: "Your new token" });
  const token = (await created.getByLabel("Token", { exact: true }).textContent())!.trim();
  expect(token).toMatch(/^tue_[A-Za-z0-9_-]{43}$/);

  // Any authenticated MCP request marks the token used; the response itself doesn't matter here.
  const res = await page.request.post("/mcp", {
    headers: { authorization: `Bearer ${token}`, accept: "application/json, text/event-stream", "content-type": "application/json" },
    data: { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } } },
  });
  expect(res.status()).not.toBe(401);
  // The token's creation refreshed the page; the check keeps its first openedAt, so it still counts this call.
  await expect(steps.getByRole("status")).toContainText("Connected. e2e laptop called Tuesday at", { timeout: 15_000 });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("list", { name: "Connectors" })).toBeVisible();

  const row = page.getByRole("list", { name: "Connected apps and tokens" }).getByRole("listitem").filter({ hasText: "e2e laptop" });
  await expect(row).toContainText("Last used");
  await row.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Revoke" }).click();
  await expect(row).toContainText("Revoked");
  // A revoked token already stopped working: Remove takes it off the list without asking.
  await row.getByRole("button", { name: "Remove" }).click();
  await expect(row).toHaveCount(0);
});
