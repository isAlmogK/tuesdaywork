import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { PATH_HEADER, requestPath } from "@/lib/auth-helpers";
import { siteOn } from "@/lib/site-on";
import { isSitePath } from "@/lib/site-paths";

/** MCP, llms.txt and OAuth discovery authenticate with Bearer tokens or are public: never redirect them. */
export function isAgentPath(pathname: string): boolean {
  return pathname === "/mcp" || pathname.startsWith("/mcp/") || pathname === "/llms.txt" || pathname.startsWith("/.well-known/");
}

// robots, sitemap, the manifest and its PNG icons, and the root icon, Apple icon and share images (with any hash Next adds).
const SEO_FILES = /^\/(?:robots\.txt|sitemap\.xml|manifest\.webmanifest|icons\/(?:192|512)|(?:(?:opengraph|twitter)-image|icon|apple-icon)(?:[-.][\w.-]*)?)$/;

/**
 * Public form pages (/f/<token>) work without a session; a team-only form checks the session on the page. So does the
 * unsubscribe page (/unsubscribe?t=), whose signed link is the authority.
 * The marketing site (landing, privacy, terms, /vs/ comparisons), its screenshots (public/site), its SEO files and the
 * icons and manifest are public too.
 */
export function isPublicPath(pathname: string): boolean {
  return pathname.startsWith("/f/") || pathname === "/unsubscribe" || isSitePath(pathname) || pathname.startsWith("/site/") || SEO_FILES.test(pathname);
}

// An optimistic check only: a cookie exists. Pages still verify the session through requireCaller().
// /oauth/consent and /oauth/account are not exempt: they need a session and return via ?next= after sign-in.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/") {
    // A session cookie may be stale, so the landing page checks the session and sends real ones to My Work.
    // A used magic link without errorCallbackURL lands on /?error=: sign-in shows the message.
    const error = request.nextUrl.searchParams.get("error");
    if (error) return NextResponse.redirect(new URL(`/sign-in?error=${encodeURIComponent(error)}`, request.url));
    return siteOn() ? NextResponse.next() : NextResponse.redirect(new URL("/my-work", request.url));
  }
  // A self-hosted server has no marketing site: a path no page has shows the app's own "not found".
  if (!siteOn() && (isSitePath(pathname) || pathname === "/sitemap.xml")) {
    return NextResponse.rewrite(new URL("/not-on-this-server", request.url));
  }
  if (isAgentPath(request.nextUrl.pathname) || isPublicPath(request.nextUrl.pathname)) return NextResponse.next();
  if (getSessionCookie(request)) {
    // Pages can't read the URL. requireCaller uses this to come back here after onboarding.
    const headers = new Headers(request.headers);
    headers.set(PATH_HEADER, requestPath(request.nextUrl));
    return NextResponse.next({ request: { headers } });
  }
  const url = new URL("/sign-in", request.url);
  const next = requestPath(request.nextUrl);
  if (next !== "/") url.searchParams.set("next", next);
  // A used or expired magic link without errorCallbackURL lands on the page with ?error=: sign-in shows the message.
  const error = request.nextUrl.searchParams.get("error");
  if (error) url.searchParams.set("error", error);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|sign-in|sign-up).*)"],
};
