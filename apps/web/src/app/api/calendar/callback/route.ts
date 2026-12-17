import { NextResponse, type NextRequest } from "next/server";
import { call, calendarRedirectUri, getCaller, readCalendarState } from "@/lib/core";
import { DEFAULT_RETURN, PKCE_COOKIE, returnUrl } from "@/server/calendar-oauth";

export const dynamic = "force-dynamic";

/** A redirect that also clears the PKCE cookie: it is single use, whatever the outcome. */
function leave(request: NextRequest, path: string, param?: [string, string]) {
  const url = returnUrl(path, request.url);
  if (param) url.searchParams.set(...param);
  const response = NextResponse.redirect(url);
  response.cookies.set(PKCE_COOKIE, "", { path: "/api/calendar", maxAge: 0 });
  return response;
}

// GET /api/calendar/callback?code&state: Google's consent screen sends the person back here.
// Never log the code, the verifier or a token: failures say only that connecting failed.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const failed = () => leave(request, DEFAULT_RETURN, ["error", "1"]);
  const state = readCalendarState(params.get("state") ?? "");

  // The person said no on Google's screen: back where they started, without the error banner.
  if (params.get("error") === "access_denied") return leave(request, state?.returnTo ?? DEFAULT_RETURN, ["calendar", "denied"]);

  const code = params.get("code");
  const codeVerifier = request.cookies.get(PKCE_COOKIE)?.value;
  if (!state || !code || !codeVerifier) return failed();
  const caller = await getCaller(request.headers);
  // The state was signed for whoever started connecting; another session finishing it is refused.
  if (!caller || caller.actor.userId !== state.userId) return failed();

  try {
    await call(caller, "calendar.connect", { code, codeVerifier, redirectUri: calendarRedirectUri });
  } catch (err) {
    // Core and the Google client put no secrets in their messages (status codes only).
    console.error("[tuesday] connecting Google Calendar failed:", err instanceof Error ? err.message : "unknown error");
    return failed();
  }
  return leave(request, state.returnTo);
}
