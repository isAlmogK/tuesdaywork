import { fileKey, importKey, incomingKey } from "@tuesday/core";
import type { NextRequest } from "next/server";
import { call, getCaller, planRefusalFor, storage, verifyUploadToken } from "@/lib/core";
import { toFailure } from "@/lib/to-failure";
import { failureResponse, okResponse } from "@/server/route-result";

export const dynamic = "force-dynamic";

const STORE_FAILED = { ok: false, code: "unknown", message: "Tuesday couldn't store the file. Nothing was saved." } as const;

// Step 3 of a file or import upload: check the token is this person's, that the bytes arrived at the signed size,
// move them out of incoming/, then record them (files.create or import.upload). A refusal deletes the bytes.
export async function POST(request: NextRequest) {
  const caller = await getCaller(request.headers);
  if (!caller) return failureResponse({ ok: false, code: "unauthorized", message: "Your session ended. Sign in again." });
  const raw = (await request.json().catch(() => null)) as { upload?: unknown } | null;
  const claims = typeof raw?.upload === "string" ? verifyUploadToken(raw.upload) : null;
  if (!claims || claims.purpose === "form" || claims.accountId !== caller.accountId || claims.userId !== caller.actor.userId) {
    return failureResponse({ ok: false, code: "invalid", message: "The upload link expired. Try again." });
  }
  const from = incomingKey(claims.id);
  // A team whose plan ended after the upload started: refused, and the bytes go.
  const refused = await planRefusalFor(caller);
  if (refused) {
    await storage.delete(from).catch(() => undefined);
    return failureResponse({ ok: false, code: "plan_required", message: refused });
  }
  const stored = await storage.size(from).catch(() => null);
  if (stored !== claims.size) return failureResponse({ ok: false, code: "invalid", message: "The upload didn't arrive. Try again." });
  const to = claims.purpose === "import" ? importKey(claims.id) : fileKey(claims.id);
  // A token is good for 10 minutes: a second finish must never overwrite (or later delete) bytes already recorded.
  if ((await storage.size(to).catch(() => null)) !== null) {
    await storage.delete(from).catch(() => undefined);
    return failureResponse({ ok: false, code: "invalid", message: "This upload was already finished." });
  }
  try {
    await storage.move(from, to);
  } catch (err) {
    console.error("[tuesday] moving an upload failed", err);
    return failureResponse(STORE_FAILED);
  }
  try {
    const data = claims.purpose === "import"
      ? await call(caller, "import.upload", { uploadId: claims.id, fileName: claims.name || "upload.csv", size: claims.size })
      : await call(caller, "files.create", {
        fileId: claims.id, name: claims.name || "file", mime: claims.mime || undefined, size: claims.size, ...claims.target,
      });
    return okResponse(data, 201);
  } catch (err) {
    await storage.delete(to).catch(() => undefined);
    return failureResponse(toFailure(err));
  }
}
