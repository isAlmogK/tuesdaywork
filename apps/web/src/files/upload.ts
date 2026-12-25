import type { Result } from "@/lib/result";
import type { FileInfo, Item } from "@/lib/types";

export const MAX_UPLOAD_MB = 25;
export type UploadTarget =
  | { workspaceId: string } | { folderId: string } | { docId: string } | { itemId: string; columnId: string }
  /** A draft for an update on the item; comments.create fileIds posts it. */
  | { itemId: string; forUpdate: true };
export type Uploaded = { file: FileInfo; item: Item | null };

const IMAGE = /^image\/(png|jpeg|gif|webp|avif)$/i;
/** Images the download route shows inline (thumbnails). */
export const isImage = (mime: string) => IMAGE.test(mime);

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

type Started = { upload: string; url: string; headers: Record<string, string> };
const CONNECTION = { ok: false, code: "unknown", message: "The upload failed. Check your connection and try again." } as const;

/** POSTs JSON to an upload route, which answers with a Result. A non-JSON refusal is reported with its status. */
async function postJson<T>(url: string, body: unknown): Promise<Result<T>> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    return CONNECTION;
  }
  try {
    return (await res.json()) as Result<T>;
  } catch {
    return { ok: false, code: "unknown", message: `The upload failed (${res.status}).` };
  }
}

/** Step 2: the bytes go straight to storage (R2, or the app's local route), never through an upload route's body. */
async function send(started: Started, file: File): Promise<Result<null>> {
  let res: Response;
  try {
    res = await fetch(started.url, { method: "PUT", headers: started.headers, body: file });
  } catch {
    return CONNECTION;
  }
  return res.ok ? { ok: true, data: null } : { ok: false, code: "unknown", message: `The upload failed (${res.status}).` };
}

async function startAndSend(body: Record<string, unknown>, file: File): Promise<Result<Started>> {
  const started = await postJson<Started>("/api/uploads", { ...body, name: file.name, mime: file.type, size: file.size });
  if (!started.ok) return started;
  const sent = await send(started.data, file);
  return sent.ok ? started : sent;
}

const tooBig = (file: File, mb: number) => ({ ok: false, code: "invalid", message: `${file.name} is over ${mb} MB` }) as const;

/** Uploads one file to storage, then records it on its target. Files over 25 MB are refused before sending. */
export async function uploadFile(file: File, target: UploadTarget): Promise<Result<Uploaded>> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return tooBig(file, MAX_UPLOAD_MB);
  const started = await startAndSend({ purpose: "file", target }, file);
  if (!started.ok) return started;
  return postJson<Uploaded>("/api/uploads/finish", { upload: started.data.upload });
}

/** Stores an .xlsx or .csv for Settings → Import and records its import job. */
export async function uploadImportFile(file: File): Promise<Result<{ uploadId: string }>> {
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return tooBig(file, MAX_UPLOAD_MB);
  const started = await startAndSend({ purpose: "import" }, file);
  if (!started.ok) return started;
  return postJson<{ uploadId: string }>("/api/uploads/finish", { upload: started.data.upload });
}

/** Sends a public form's file to storage. The form submission then carries the returned upload token. */
export async function uploadFormFile(formToken: string, columnId: string, file: File): Promise<Result<{ upload: string }>> {
  if (file.size > 10 * 1024 * 1024) return tooBig(file, 10);
  const started = await startAndSend({ purpose: "form", formToken, columnId }, file);
  return started.ok ? { ok: true, data: { upload: started.data.upload } } : started;
}

/** Sends a support screenshot to storage, signed for the person. The support request then carries the returned token. */
export async function uploadSupportFile(file: File): Promise<Result<{ upload: string }>> {
  if (file.size > 10 * 1024 * 1024) return tooBig(file, 10);
  const started = await startAndSend({ purpose: "support" }, file);
  return started.ok ? { ok: true, data: { upload: started.data.upload } } : started;
}
