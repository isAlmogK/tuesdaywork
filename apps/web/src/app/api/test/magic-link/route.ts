import { NextResponse, type NextRequest } from "next/server";
import { e2eEnabled, latestMagicLink } from "@/lib/test-mailbox";

export const dynamic = "force-dynamic";

// Test-only: the latest magic link sent to an email. 404 unless TUESDAY_E2E=1.
export function GET(request: NextRequest) {
  if (!e2eEnabled()) return new NextResponse(null, { status: 404 });
  const email = request.nextUrl.searchParams.get("email") ?? "";
  return NextResponse.json({ url: latestMagicLink(email) });
}
