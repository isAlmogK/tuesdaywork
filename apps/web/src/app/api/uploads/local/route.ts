import { incomingKey, LocalDiskStorage } from "@tuesday/core";
import type { NextRequest } from "next/server";
import { storage, verifyLocalUploadToken } from "@/lib/core";
import { failureResponse } from "@/server/route-result";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60 * 1000;

// Step 2 of an upload on local disk (development and self-hosting). With R2 the browser PUTs to R2 instead, so this
// route answers not_found there.
export async function PUT(request: NextRequest) {
  if (storage.presignPut) return failureResponse({ ok: false, code: "not_found", message: "Not found" });
  // Support screenshots too: they are PUT here like any upload, and only a support request can use them afterwards.
  const claims = verifyLocalUploadToken(request.nextUrl.searchParams.get("upload") ?? "");
  if (!claims) return failureResponse({ ok: false, code: "invalid", message: "The upload link expired. Try again." });
  if (Number(request.headers.get("content-length") ?? "-1") !== claims.size || !request.body) {
    return failureResponse({ ok: false, code: "invalid", message: "The file's size doesn't match. Try again." });
  }
  try {
    await storage.put(incomingKey(claims.id), request.body, claims.size);
  } catch (err) {
    console.error("[tuesday] storing an upload failed", err);
    return failureResponse({ ok: false, code: "unknown", message: "Tuesday couldn't store the file. Nothing was saved." });
  }
  if (storage instanceof LocalDiskStorage) await storage.sweepIncoming(DAY_MS).catch(() => undefined);
  return new Response(null, { status: 200 });
}
