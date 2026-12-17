import { isImage } from "@/files/upload";
import type { FileInfo } from "@/lib/types";

export { isImage };

/** Files one update may carry (core's MAX_FILES_PER_COMMENT). */
export const MAX_FILES_PER_UPDATE = 10;
export const TOO_MANY_FILES = `An update holds at most ${MAX_FILES_PER_UPDATE} files.`;

/** A file picked in the composer: uploading, uploaded as a draft (fileId), or failed. */
export interface Upload {
  key: string;
  file: File;
  status: "uploading" | "done" | "failed";
  fileId?: string;
  message?: string;
  retry?: boolean;
}

/** Post is enabled with text or at least one uploaded file, once no upload is still running. */
export function canPost(text: string, uploads: Upload[]): boolean {
  if (uploads.some((u) => u.status === "uploading")) return false;
  return text.trim().length > 0 || uploads.some((u) => u.status === "done");
}

/** The draft ids an update posts with, in chip order. */
export const postedFileIds = (uploads: Upload[]): string[] => uploads.flatMap((u) => (u.status === "done" && u.fileId ? [u.fileId] : []));

/** Which of `files` still fit beside `count` chips, and whether some were left out. */
export function fitUploads(count: number, files: File[]): { take: File[]; tooMany: boolean } {
  const room = Math.max(0, MAX_FILES_PER_UPDATE - count);
  return { take: files.slice(0, room), tooMany: files.length > room };
}

/** Pasting attaches images (a screenshot from the clipboard); pasted text stays text. */
export const pastedImages = (files: File[]): File[] => files.filter((f) => f.type.startsWith("image/"));

/** What an update with files and no text says after its author. */
export const fileSummary = (count: number): string => `attached ${count} ${count === 1 ? "file" : "files"}`;

/** A chip's failure line. A refusal (too big, say) gives its own reason and can't be retried. */
export function failureText(name: string, failure: { code: string; message: string }): { message: string; retry: boolean } {
  return failure.code === "invalid" ? { message: failure.message, retry: false } : { message: `Couldn't upload ${name}.`, retry: true };
}

/** A posted update shows its images as thumbnails, then its other files as chips. */
export function splitAttachments(files: FileInfo[]): { images: FileInfo[]; others: FileInfo[] } {
  return { images: files.filter((f) => isImage(f.mime)), others: files.filter((f) => !isImage(f.mime)) };
}

/**
 * Where a file on an item lives, for the Files tab. A file with neither a column nor an update is one
 * items.moveToBoard found no Files column for. (files.list { itemId } already leaves out drafts.)
 */
export function fileSource(file: FileInfo, columns: { id: string; title: string }[]): string {
  if (file.commentId) return "In an update";
  if (file.emailMessageId) return "In an email";
  if (!file.columnId) return "On this item";
  const column = columns.find((c) => c.id === file.columnId);
  return column ? `In ${column.title}` : "In a Files column";
}
