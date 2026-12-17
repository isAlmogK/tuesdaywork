import { NextResponse, type NextRequest } from "next/server";
import { call, getCaller } from "@/lib/core";
import { e2eEnabled } from "@/lib/test-mailbox";

export const dynamic = "force-dynamic";

// Test-only: bulk-creates items through items.create for the performance check. 404 unless TUESDAY_E2E=1.
// One at a time on purpose: items.create takes the next position from the current max, so parallel creates
// would share positions and the board's order would no longer match the item numbers.
export async function POST(request: NextRequest) {
  if (!e2eEnabled()) return new NextResponse(null, { status: 404 });
  const caller = await getCaller(request.headers);
  if (!caller) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const body = (await request.json()) as { boardId?: string; count?: number };
  const total = Math.min(Math.max(0, Math.floor(body.count ?? 0)), 10_000);
  for (let i = 1; i <= total; i++) {
    await call(caller, "items.create", { boardId: body.boardId ?? "", name: `Seeded item ${i}` });
  }
  return NextResponse.json({ created: total });
}
