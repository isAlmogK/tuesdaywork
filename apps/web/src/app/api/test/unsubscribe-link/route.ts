import { NextResponse, type NextRequest } from "next/server";
import { getCaller, unsubscribeLinkFor } from "@/lib/core";
import { e2eEnabled } from "@/lib/test-mailbox";

export const dynamic = "force-dynamic";

// Test-only: an unsubscribe link for the signed-in person's active team. 404 unless TUESDAY_E2E=1.
export async function GET(request: NextRequest) {
  if (!e2eEnabled()) return new NextResponse(null, { status: 404 });
  const caller = await getCaller(request.headers);
  if (!caller) return new NextResponse(null, { status: 401 });
  const kind = request.nextUrl.searchParams.get("kind") === "assigned" ? "assigned" : "mention";
  return NextResponse.json({ url: unsubscribeLinkFor(caller.accountId, caller.actor.userId, [kind]) });
}
