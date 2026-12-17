import { expect, test } from "vitest";
import { consentCopy, destination } from "./consent-copy";

test("one team names it; several are listed", () => {
  expect(consentCopy("Claude", "dana@example.com", ["Harbor"])).toEqual({
    description: "Claude will act as dana@example.com in the team Harbor.",
    scope: "Read and change workspaces, boards, items and comments in Harbor",
  });
  expect(consentCopy("Claude", "dana@example.com", ["Harbor", "Cedar Dev", "Side"])).toEqual({
    description: "Claude will act as dana@example.com in your teams Harbor, Cedar Dev and Side.",
    scope: "Read and change workspaces, boards, items and comments in each of these teams",
  });
});

test("the address access goes to is always named; only known apps and this computer go without a warning", () => {
  expect(destination("Claude", "https://claude.ai/api/mcp/auth_callback")).toEqual({ line: "Access goes to claude.ai.", known: true });
  expect(destination("ChatGPT", "https://chatgpt.com/connector_platform_oauth_redirect")).toEqual({ line: "Access goes to chatgpt.com.", known: true });
  for (const local of ["http://localhost:33418/callback", "http://127.0.0.1:9000/cb", "http://[::1]:9000/cb"]) {
    expect(destination("Claude Code", local)).toEqual({ line: "Access goes to an app on this computer.", known: true });
  }
  expect(destination("Cursor", "cursor://anysphere.cursor/cb")).toMatchObject({ line: "Access goes to an app on this device (cursor:).", known: false });
});

test("an app that only calls itself Claude gets a warning with its real address", () => {
  for (const uri of ["https://evil.example/cb", "https://claude.ai.evil.example/cb", "https://evil.example/claude.ai", "https://claude.ai@evil.example/cb"]) {
    const d = destination("Claude", uri);
    expect(d.known).toBe(false);
    expect(d.line).toMatch(/^Access goes to (claude\.ai\.)?evil\.example\.$/);
    expect(d.warning).toBe("Tuesday can't confirm this is Claude: apps choose their own name. Approve only if you started this yourself and know the address above.");
  }
  // http to a known name isn't that app, and a missing or broken address is never trusted.
  expect(destination("Claude", "http://claude.ai/cb").known).toBe(false);
  expect(destination("Claude", undefined)).toMatchObject({ line: "This link doesn't say where access goes.", known: false });
  expect(destination("Claude", "not a url").known).toBe(false);
});
