import { NextResponse, type NextRequest } from "next/server";
import { runAllJobs } from "@/lib/core";
import { cronAccess } from "@/server/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Vercel Cron calls this every minute (apps/web/vercel.json). Self-hosted servers run the worker instead.
export async function GET(request: NextRequest) {
  const access = cronAccess(request.headers.get("authorization"), process.env);
  if (access === "unauthorized") return NextResponse.json({ ok: false, code: "unauthorized", message: "Wrong or missing CRON_SECRET." }, { status: 401 });
  if (access === "unconfigured") {
    console.error("[tuesday] /api/cron/jobs did nothing: set CRON_SECRET so Vercel Cron can run automation jobs");
    return NextResponse.json({ ok: false, code: "unknown", message: "CRON_SECRET is not set." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, data: await runAllJobs({ limit: 200, deadlineMs: 50_000 }) });
}
