import type { UploadPurpose, UploadTarget } from "@tuesday/core";
import type { Failure } from "@/lib/result";

export interface UploadStart {
  purpose: UploadPurpose;
  name: string;
  mime: string;
  size: number;
  target?: UploadTarget;
  formToken?: string;
  columnId?: string;
}

const TARGET_KEYS = ["workspaceId", "folderId", "docId", "itemId", "columnId"] as const;
const shortString = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200;

/** The body of POST /api/uploads. Ids are checked later by the action that records the file. */
export function parseStart(raw: unknown): { ok: true; start: UploadStart } | Failure {
  const bad = (message: string): Failure => ({ ok: false, code: "invalid", message });
  if (!raw || typeof raw !== "object") return bad("Send JSON with purpose, name, mime and size");
  const r = raw as Record<string, unknown>;
  if (r.purpose !== "file" && r.purpose !== "import" && r.purpose !== "form" && r.purpose !== "support") {
    return bad("purpose must be file, import, form or support");
  }
  const name = (typeof r.name === "string" ? r.name.trim() : "").slice(0, 1000) || "file";
  const mime = typeof r.mime === "string" ? r.mime.slice(0, 200) : "";
  const size = typeof r.size === "number" && Number.isInteger(r.size) ? r.size : 0;
  if (size < 1) return bad("The file is empty");
  if (r.purpose === "form") {
    if (!shortString(r.formToken) || !shortString(r.columnId)) return bad("Pass formToken and columnId");
    return { ok: true, start: { purpose: "form", name, mime, size, formToken: r.formToken, columnId: r.columnId } };
  }
  // A support screenshot is signed for the person; the support request says where it goes.
  if (r.purpose === "import" || r.purpose === "support") return { ok: true, start: { purpose: r.purpose, name, mime, size } };
  const t = (r.target && typeof r.target === "object" ? r.target : {}) as Record<string, unknown>;
  const target: UploadTarget = {};
  for (const key of TARGET_KEYS) if (shortString(t[key])) target[key] = t[key];
  if (t.forUpdate === true) target.forUpdate = true;
  return { ok: true, start: { purpose: "file", name, mime, size, target } };
}
