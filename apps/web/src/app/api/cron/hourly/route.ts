import { NextResponse, type NextRequest } from "next/server";
import { runHourlyWork } from "@/lib/core";
import { cronAccess } from "@/server/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel Cron calls this at 7 minutes past every hour (apps/web/vercel.json): plan notices and deletions (TUESDAY_PLANS=cloud)
// and old file bytes. Self-hosted servers run it from the worker instead.
export async function GET(request: NextRequest) {
  const access = cronAccess(request.headers.get("authorization"), process.env);
  if (access === "unauthorized") return NextResponse.json({ ok: false, code: "unauthorized", message: "Wrong or missing CRON_SECRET." }, { status: 401 });
  if (access === "unconfigured") {
    console.error("[tuesday] /api/cron/hourly did nothing: set CRON_SECRET so Vercel Cron can run the hourly job");
    return NextResponse.json({ ok: false, code: "unknown", message: "CRON_SECRET is not set." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, data: await runHourlyWork({ deadlineMs: 50_000 }) });
}
