import { expect, test } from "vitest";
import { CHECK_BLOCKED, INVITE_ONLY, LINK_EXPIRED, joinableInvitations, magicLinkUrls, onboardingPath, readSignInParams, requestPath, safeNext, signInErrorText, teamSlug, withoutAuthError } from "./auth-helpers";

test("safeNext keeps same-site paths only", () => {
  expect(safeNext("/boards/1?view=kanban")).toBe("/boards/1?view=kanban");
  expect(safeNext("https://evil.example")).toBeNull();
  expect(safeNext("//evil.example")).toBeNull();
  expect(safeNext("/\\evil.example")).toBeNull();
  expect(safeNext(["/a", "/b"])).toBeNull();
  expect(safeNext(undefined)).toBeNull();
});

// After any normalization the result must be a path on this site: one leading "/", never "//" or "/\\", no scheme.
const OFF_SITE = [
  "/.//evil.com", "/a/..//evil.com", "/%2e//evil.com", "/./\\evil.com", "//evil.com", "/\\evil.com",
  "https://evil.com", "http:evil.com", "javascript:alert(1)", "/\t/evil.com", "\\\\evil.com",
];

test("safeNext rejects every value that normalizes to another site", () => {
  for (const raw of OFF_SITE) expect(safeNext(raw), raw).toBeNull();
});

test("safeNext keeps normal paths, with their query and hash, and leaves encoded slashes encoded", () => {
  expect(safeNext("/")).toBe("/");
  expect(safeNext("/boards/1?view=kanban&g=groups")).toBe("/boards/1?view=kanban&g=groups");
  expect(safeNext("/settings/tokens?all=1#list")).toBe("/settings/tokens?all=1#list");
  expect(safeNext("/%2F%2Fevil.com")).toBe("/%2F%2Fevil.com");
  expect(safeNext("/a/./b/../c")).toBe("/a/c");
});

test("withoutAuthError and readSignInParams never return an off-site path", () => {
  for (const raw of OFF_SITE) {
    expect(withoutAuthError(raw), raw).toBeNull();
    expect(readSignInParams({ next: raw }).next, raw).toBeNull();
  }
  expect(readSignInParams({ next: "/.//evil.com?error=X" })).toEqual({ next: null, expired: false, notAllowed: false });
  expect(requestPath({ pathname: "//evil.com", search: "" })).toBe("/");
  expect(withoutAuthError("/%2F%2Fevil.com?error=X")).toBe("/%2F%2Fevil.com");
});

test("teamSlug is lowercase, dashed and unique by suffix", () => {
  expect(teamSlug("Acme Marketing!", "x1y2z3")).toBe("acme-marketing-x1y2z3");
  expect(teamSlug("   ", "abc123")).toBe("team-abc123");
  expect(teamSlug("a".repeat(80), "s").length).toBeLessThanOrEqual(42);
});

test("withoutAuthError drops Better Auth's error parameters and Next's _rsc, and keeps the rest", () => {
  expect(withoutAuthError("/boards/1?view=kanban&error=INVALID_TOKEN")).toBe("/boards/1?view=kanban");
  expect(withoutAuthError("/?error=INVALID_TOKEN&error_description=x")).toBe("/");
  expect(withoutAuthError("/boards/1?_rsc=abc")).toBe("/boards/1");
  expect(withoutAuthError("/boards/1#top")).toBe("/boards/1#top");
  expect(withoutAuthError(null)).toBeNull();
  expect(requestPath({ pathname: "/boards/1", search: "?g=groups&error=X" })).toBe("/boards/1?g=groups");
});

test("readSignInParams: an error on the page or inside next means the link expired, and next is cleaned", () => {
  expect(readSignInParams({ next: "/boards/1", error: "INVALID_TOKEN" })).toEqual({ next: "/boards/1", expired: true, notAllowed: false });
  expect(readSignInParams({ next: "/boards/1?error=INVALID_TOKEN" })).toEqual({ next: "/boards/1", expired: true, notAllowed: false });
  expect(readSignInParams({ next: "/boards/1" })).toEqual({ next: "/boards/1", expired: false, notAllowed: false });
  expect(readSignInParams({ next: "https://evil.example", error: ["a", "b"] })).toEqual({ next: null, expired: false, notAllowed: false });
  expect(LINK_EXPIRED).toBe("This link expired. Request a new one.");
});

test("readSignInParams: a refused sign-up is not an expired link", () => {
  // Magic link clicked after access ended: our own code, in any mode.
  expect(readSignInParams({ error: "SIGNUP_INVITE_ONLY" })).toEqual({ next: null, expired: false, notAllowed: true });
  // Google: Better Auth's generic code, read as a refusal only while sign-up is invite-only.
  expect(readSignInParams({ error: "unable_to_create_user" }, true)).toEqual({ next: null, expired: false, notAllowed: true });
  expect(readSignInParams({ error: "unable_to_create_user" }, false)).toEqual({ next: null, expired: true, notAllowed: false });
  expect(INVITE_ONLY).toBe("Sign-up is by invitation here. Ask the person who runs this Tuesday to add your email.");
});

test("magic links return to the page asked for; errors go back to sign-in with next", () => {
  expect(magicLinkUrls("/boards/1?view=kanban")).toEqual({
    callbackURL: "/boards/1?view=kanban",
    newUserCallbackURL: "/boards/1?view=kanban",
    errorCallbackURL: "/sign-in?next=%2Fboards%2F1%3Fview%3Dkanban",
  });
  expect(magicLinkUrls(null)).toEqual({ callbackURL: "/", newUserCallbackURL: "/onboarding", errorCallbackURL: "/sign-in" });
});

test("onboardingPath carries next, except for the home page", () => {
  expect(onboardingPath("/boards/1")).toBe("/onboarding?next=%2Fboards%2F1");
  expect(onboardingPath("/")).toBe("/onboarding");
  expect(onboardingPath(null)).toBe("/onboarding");
});

test("joinableInvitations keeps pending invitations that haven't expired", () => {
  const now = new Date("2026-11-14T12:00:00Z");
  const invitations = [
    { id: "a", organizationName: "Acme", status: "pending", expiresAt: new Date("2026-11-15T00:00:00Z") },
    { id: "b", organizationName: "Old", status: "pending", expiresAt: "2026-11-13T00:00:00Z" },
    { id: "c", organizationName: "Done", status: "accepted", expiresAt: new Date("2026-11-20T00:00:00Z") },
  ];
  expect(joinableInvitations(invitations, now).map((i) => i.id)).toEqual(["a"]);
});

test("signInErrorText puts the bot check's refusals in plain words and keeps other messages", () => {
  for (const code of ["MISSING_RESPONSE", "VERIFICATION_FAILED"]) {
    expect(signInErrorText({ code, message: "Captcha verification failed" })).toBe("We couldn't check that you're a person. Wait a moment, then try again.");
  }
  // No token after the wait: the check is blocked, and waiting longer won't help.
  expect(CHECK_BLOCKED).toMatch(/blocker/);
  expect(CHECK_BLOCKED).toMatch(/reload/);
  expect(signInErrorText({ code: "OTHER", message: "Too many requests." })).toBe("Too many requests.");
  expect(signInErrorText({})).toBe("We couldn't send the link. Try again.");
});
