const BASE = "http://tuesday.invalid";

/** One leading "/" and nothing a browser reads as another host: not "//" and not "/\" (browsers treat "\" as "/"). */
const isSitePath = (path: string) => path.startsWith("/") && !path.startsWith("//") && !path.startsWith("/\\");

/** A redirect target from ?next=, accepted only when it is a path on this site. The value is normalized the way a
 *  browser would (dot segments, backslashes, tabs) and checked again, so "/.//evil.com" can't become "//evil.com". */
export function safeNext(raw: string | string[] | undefined): string | null {
  if (typeof raw !== "string" || !isSitePath(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return null;
  }
  if (url.origin !== BASE) return null;
  const path = url.pathname + url.search + url.hash;
  return isSitePath(path) ? path : null;
}

/** Better Auth needs a unique slug per team; the name stays the team's display name. */
export function teamSlug(name: string, suffix: string = Math.random().toString(36).slice(2, 8)): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "team";
  return `${base}-${suffix}`;
}

export const LINK_EXPIRED = "This link expired. Request a new one.";
/** Matches core's INVITE_ONLY_MESSAGE; Client Components can't import core's runtime. */
export const INVITE_ONLY = "Sign-up is by invitation here. Ask the person who runs this Tuesday to add your email.";
/** Core's SIGNUP_INVITE_ONLY error code. */
export const SIGNUP_INVITE_ONLY = "SIGNUP_INVITE_ONLY";

/** The bot check gave no token in time: it waits for a tick, or something blocks it. Nothing was sent. */
export const CHECK_BLOCKED =
  "The check that you're a person hasn't passed. Tick its box if you see one. If not, turn off any content blocker for this page and reload it.";

/** What the sign-in form shows when a link wasn't sent. The two codes are Better Auth's for a missing or failed bot check. */
export function signInErrorText(error: { code?: string; message?: string }): string {
  if (error.code === "MISSING_RESPONSE" || error.code === "VERIFICATION_FAILED") {
    return "We couldn't check that you're a person. Wait a moment, then try again.";
  }
  return error.message ?? "We couldn't send the link. Try again.";
}

/** The proxy passes the requested path to pages in this request header (pages can't read the URL). */
export const PATH_HEADER = "x-tuesday-path";

// Better Auth appends error and error_description to a callback URL when a magic link is used, expired or unknown.
// Next adds _rsc to client navigations. None of them belong in a page someone asked for.
const NOISE_PARAMS = ["error", "error_description", "_rsc"];

/** The path without those parameters, or null when it isn't a path on this site (checked before and after). */
export function withoutAuthError(path: string | null): string | null {
  const safe = safeNext(path ?? undefined);
  if (safe === null) return null;
  const url = new URL(safe, BASE);
  for (const name of NOISE_PARAMS) url.searchParams.delete(name);
  return safeNext(url.pathname + url.search + url.hash);
}

export function requestPath(url: { pathname: string; search: string }): string {
  return withoutAuthError(url.pathname + url.search) ?? "/";
}

/**
 * The sign-in page's query. A refused sign-up (our SIGNUP_INVITE_ONLY, or Better Auth's unable_to_create_user from
 * Google while sign-up is invite-only) is notAllowed; any other error means the link expired.
 */
export function readSignInParams(
  params: Record<string, string | string[] | undefined>,
  inviteOnly = false,
): { next: string | null; expired: boolean; notAllowed: boolean } {
  const next = safeNext(params.next);
  const nextHadError = next !== null && new URL(next, BASE).searchParams.has("error");
  const error = typeof params.error === "string" ? params.error : null;
  const notAllowed = error === SIGNUP_INVITE_ONLY || (inviteOnly && error === "unable_to_create_user");
  return { next: withoutAuthError(next), expired: !notAllowed && (error !== null || nextHadError), notAllowed };
}

/** Where Better Auth sends the browser from a magic link (or Google): the page asked for, onboarding for a new user,
 *  and back to sign-in, keeping next, when the link is used or expired. */
export function magicLinkUrls(next: string | null): { callbackURL: string; newUserCallbackURL: string; errorCallbackURL: string } {
  return {
    callbackURL: next ?? "/",
    newUserCallbackURL: next ?? "/onboarding",
    errorCallbackURL: next ? `/sign-in?next=${encodeURIComponent(next)}` : "/sign-in",
  };
}

export function onboardingPath(next: string | null): string {
  return next && next !== "/" ? `/onboarding?next=${encodeURIComponent(next)}` : "/onboarding";
}

export interface JoinableInvitation { id: string; status: string; expiresAt: Date | string; organizationName?: string }

/** Better Auth's listUserInvitations returns pending invitations, expired ones included. */
export function joinableInvitations<T extends JoinableInvitation>(invitations: T[], now: Date = new Date()): T[] {
  return invitations.filter((i) => i.status === "pending" && new Date(i.expiresAt).getTime() > now.getTime());
}
