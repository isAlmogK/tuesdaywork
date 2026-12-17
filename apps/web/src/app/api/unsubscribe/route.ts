import { type NextRequest, NextResponse } from "next/server";
import { unsubscribeLink } from "@/lib/core";

export const dynamic = "force-dynamic";

/**
 * One-click unsubscribe (RFC 8058): mail providers POST here from their own Unsubscribe button. The signed token is
 * the authority, so there's no session and no CSRF check. 200 with no body, 400 for a bad token.
 */
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("t") ?? "";
  try {
    const result = await unsubscribeLink(token);
    return new NextResponse(null, { status: result.ok ? 200 : 400 });
  } catch (err) {
    console.error("[tuesday] one-click unsubscribe failed", err instanceof Error ? err.message : err);
    return new NextResponse(null, { status: 500 });
  }
}
