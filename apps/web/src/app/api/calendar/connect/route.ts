import { authUrl, READ_SCOPES, WRITE_SCOPES } from "@tuesday/core";
import { NextResponse, type NextRequest } from "next/server";
import { calendarRedirectUri, getCaller, googleRuntime, signCalendarState } from "@/lib/core";
import { DEFAULT_RETURN, PKCE_COOKIE, pkcePair, safeReturn, STATE_TTL_MS } from "@/server/calendar-oauth";

export const dynamic = "force-dynamic";

// GET /api/calendar/connect?write=1&return=/boards/x: off to Google's consent screen, with PKCE and a signed state.
// write=1 also asks to write events (board syncs); without it Tuesday only reads.
export async function GET(request: NextRequest) {
  const caller = await getCaller(request.headers);
  if (!caller) return NextResponse.redirect(new URL("/sign-in", request.url));
  // Settings → Calendar explains what the server is missing.
  if (!googleRuntime) return NextResponse.redirect(new URL(DEFAULT_RETURN, request.url));

  const params = request.nextUrl.searchParams;
  const write = params.get("write") === "1";
  const { verifier, challenge } = pkcePair();
  const state = signCalendarState({ userId: caller.actor.userId, write, returnTo: safeReturn(params.get("return")) });
  const response = NextResponse.redirect(authUrl({
    clientId: googleRuntime.clientId,
    redirectUri: calendarRedirectUri,
    scopes: write ? [...READ_SCOPES, ...WRITE_SCOPES] : READ_SCOPES,
    state,
    codeChallenge: challenge,
  }));
  response.cookies.set(PKCE_COOKIE, verifier, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: STATE_TTL_MS / 1000,
    path: "/api/calendar",
  });
  return response;
}
