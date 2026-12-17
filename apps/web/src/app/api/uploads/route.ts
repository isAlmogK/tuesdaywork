import { randomUUID } from "node:crypto";
import { incomingKey, MAX_UPLOAD_BYTES, UPLOAD_TTL_MS, type UploadClaims } from "@tuesday/core";
import { FORM_CLOSED, MAX_FORM_FILE_BYTES } from "@tuesday/core/form-text";
import type { NextRequest } from "next/server";
import { clientIp } from "@/forms/render";
import { isScreenshot, MAX_SCREENSHOT_MB } from "@/components/shell/support-info";
import { admitPublicFormUpload, getCaller, loadPublicForm, planRefusalFor, sessionUserId, signUploadToken, storage } from "@/lib/core";
import { admitSupportUpload } from "@/lib/support";
import { failureResponse, okResponse } from "@/server/route-result";
import { parseStart } from "@/server/uploads";

export const dynamic = "force-dynamic";

const SESSION_ENDED = { ok: false, code: "unauthorized", message: "Your session ended. Sign in again." } as const;

// Step 1 of an upload: check who is sending what, then hand back a signed token and where to PUT the bytes (R2, or
// this app's local route). Nothing is stored yet, so a refused or abandoned upload costs nothing.
export async function POST(request: NextRequest) {
  const parsed = parseStart(await request.json().catch(() => null));
  if (!parsed.ok) return failureResponse(parsed);
  const { start } = parsed;
  const caller = await getCaller(request.headers);
  const base = { id: randomUUID(), name: start.name, mime: start.mime, size: start.size, exp: Date.now() + UPLOAD_TTL_MS };
  let claims: UploadClaims;
  if (start.purpose === "form") {
    const loaded = await loadPublicForm(start.formToken!, caller);
    if (loaded.status === "unavailable") return failureResponse({ ok: false, code: "not_found", message: FORM_CLOSED });
    if (loaded.status === "sign_in") return failureResponse({ ok: false, code: "unauthorized", message: "Sign in to your team to fill in this form." });
    if (!loaded.form.questions.some((q) => q.columnId === start.columnId && q.type === "files")) {
      return failureResponse({ ok: false, code: "invalid", message: "This form has no such file question." });
    }
    if (start.size > MAX_FORM_FILE_BYTES) return failureResponse({ ok: false, code: "invalid", message: "Each file can be at most 10 MB." });
    const admitted = await admitPublicFormUpload(start.formToken!, clientIp(request.headers));
    if (admitted === "unavailable") return failureResponse({ ok: false, code: "not_found", message: FORM_CLOSED });
    if (admitted === "limited") return failureResponse({ ok: false, code: "invalid", message: "Too many uploads from here. Wait a few minutes and try again." });
    claims = { ...base, purpose: "form", formToken: start.formToken, columnId: start.columnId };
  } else if (start.purpose === "support") {
    // Any signed-in person, with or without a team, locked or not: it asks no team's plan. Signed for them alone.
    const userId = caller?.actor.userId ?? (await sessionUserId(request.headers));
    if (!userId) return failureResponse(SESSION_ENDED);
    if (!isScreenshot(start.mime)) return failureResponse({ ok: false, code: "invalid", message: "Attach a PNG, JPEG, GIF, WebP or AVIF image." });
    if (start.size > MAX_SCREENSHOT_MB * 1024 * 1024) return failureResponse({ ok: false, code: "invalid", message: `Each screenshot can be at most ${MAX_SCREENSHOT_MB} MB.` });
    const admitted = await admitSupportUpload(clientIp(request.headers));
    if (admitted === "unavailable") return failureResponse({ ok: false, code: "not_found", message: "Screenshots can't be sent right now." });
    if (admitted === "limited") return failureResponse({ ok: false, code: "invalid", message: "Too many uploads from here. Wait a few minutes and try again." });
    claims = { ...base, purpose: "support", accountId: caller?.accountId ?? null, userId };
  } else {
    if (!caller) return failureResponse(SESSION_ENDED);
    // Tuesday Cloud: a team whose trial or plan has ended stores nothing new (a public form asks its own team, in core).
    const refused = await planRefusalFor(caller);
    if (refused) return failureResponse({ ok: false, code: "plan_required", message: refused });
    if (start.purpose === "import" && caller.actor.role !== "admin") {
      return failureResponse({ ok: false, code: "forbidden", message: "Only admins can import boards." });
    }
    if (start.size > MAX_UPLOAD_BYTES) return failureResponse({ ok: false, code: "invalid", message: "Files can be at most 25 MB" });
    claims = { ...base, purpose: start.purpose, accountId: caller.accountId, userId: caller.actor.userId, ...(start.target ? { target: start.target } : {}) };
  }
  const upload = signUploadToken(claims);
  const contentType = claims.mime || "application/octet-stream";
  let url: string;
  try {
    url = storage.presignPut
      ? await storage.presignPut(incomingKey(claims.id), { size: claims.size, contentType, expiresIn: UPLOAD_TTL_MS / 1000 })
      : `/api/uploads/local?upload=${encodeURIComponent(upload)}`;
  } catch (err) {
    console.error("[tuesday] presigning an upload failed", err);
    return failureResponse({ ok: false, code: "unknown", message: "Tuesday couldn't start the upload. Try again." });
  }
  return okResponse({ upload, url, headers: { "content-type": contentType } }, 201);
}
