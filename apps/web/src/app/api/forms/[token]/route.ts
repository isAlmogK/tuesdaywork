import { type FormUpload, incomingKey } from "@tuesday/core";
import { FORM_CHECK_FAILED, FORM_CLOSED, FORM_LIMITED, FORM_SAVE_FAILED } from "@tuesday/core/form-text";
import type { NextRequest } from "next/server";
import { clientIp, parseSubmission } from "@/forms/render";
import { getCaller, loadPublicForm, submitPublicForm, verifyUploadToken } from "@/lib/core";
import { failureResponse, okResponse } from "@/server/route-result";
import { readFormData } from "@/server/upload";

export const dynamic = "force-dynamic";

/** Room for the text answers (files go to storage first and arrive as upload tokens). */
const ANSWERS_BYTES = 1024 * 1024;
const SIGN_IN = "Sign in to your team to fill in this form.";

// Public form submissions: no session needed (team-only forms check theirs). The proxy never sees /api.
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const caller = await getCaller(request.headers);
  const loaded = await loadPublicForm(token, caller);
  if (loaded.status === "unavailable") return failureResponse({ ok: false, code: "not_found", message: FORM_CLOSED });
  if (loaded.status === "sign_in") return failureResponse({ ok: false, code: "unauthorized", message: SIGN_IN });
  const read = await readFormData(request, ANSWERS_BYTES, {
    tooBig: { ok: false, code: "invalid", message: "The answers are too long." },
    unreadable: { ok: false, code: "invalid", message: "Send the answers as multipart/form-data" },
  });
  if (!read.ok) return failureResponse(read);
  const parsed = parseSubmission(loaded.form.questions, read.form, loaded.form.hidden);
  // Files were sent to storage first (POST /api/uploads); each answer is that upload's signed token.
  const uploads: FormUpload[] = [];
  const badFiles: Record<string, string> = {};
  const seen = new Set<string>();
  for (const { columnId, upload } of parsed.uploads) {
    const claims = verifyUploadToken(upload);
    if (!claims || claims.purpose !== "form" || claims.formToken !== token || claims.columnId !== columnId) {
      badFiles[columnId] = "Upload the file again.";
      continue;
    }
    if (seen.has(claims.id)) continue; // the same upload sent twice: keep the first
    seen.add(claims.id);
    uploads.push({ columnId, name: claims.name || "file", mime: claims.mime, size: claims.size, key: incomingKey(claims.id) });
  }
  if (Object.keys(badFiles).length > 0) {
    return failureResponse({ ok: false, code: "invalid", message: "Check the highlighted answers.", details: { fields: badFiles } });
  }
  const result = await submitPublicForm(token, parsed.answers, uploads, {
    ip: clientIp(request.headers), honeypot: parsed.honeypot, started: parsed.started, turnstileToken: parsed.turnstileToken,
    session: caller ? { accountId: caller.accountId } : null,
  });
  if (result.ok) return okResponse({ afterSubmit: result.afterSubmit });
  switch (result.reason) {
    case "invalid":
      return failureResponse({ ok: false, code: "invalid", message: "Check the highlighted answers.", details: { fields: result.fields } });
    case "check":
      return failureResponse({ ok: false, code: "invalid", message: FORM_CHECK_FAILED });
    case "limited":
      return failureResponse({ ok: false, code: "rate_limited", message: FORM_LIMITED });
    case "unavailable":
      return failureResponse({ ok: false, code: "not_found", message: FORM_CLOSED });
    case "sign_in":
      return failureResponse({ ok: false, code: "unauthorized", message: SIGN_IN });
    default:
      return failureResponse({ ok: false, code: "unknown", message: FORM_SAVE_FAILED });
  }
}
