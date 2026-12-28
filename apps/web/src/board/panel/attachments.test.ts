import { expect, test } from "vitest";
import type { FileInfo } from "@/lib/types";
import {
  canPost, failureText, fileSource, fileSummary, fitUploads, isImage, pastedImages, postedFileIds, splitAttachments, type Upload,
} from "./attachments";

const file = (id: string, over: Partial<FileInfo> = {}): FileInfo => ({
  id, workspaceId: "w", itemId: "i", columnId: null, docId: null, folderId: null, commentId: null, emailMessageId: null, name: `${id}.txt`, mime: "text/plain",
  size: 1, uploadedBy: null, createdAt: "2026-11-27T00:00:00.000Z", updatedAt: "2026-11-27T00:00:00.000Z", downloadPath: `/api/files/${id}`, ...over,
});
const upload = (key: string, status: Upload["status"], fileId?: string): Upload => ({ key, file: new File(["x"], `${key}.txt`), status, fileId });

test("images are the types the download route shows inline", () => {
  for (const mime of ["image/png", "image/jpeg", "image/gif", "image/webp"]) expect(isImage(mime)).toBe(true);
  for (const mime of ["image/svg+xml", "application/pdf", "text/plain", ""]) expect(isImage(mime)).toBe(false);
});

test("Post needs text or an uploaded file, and waits for uploads in progress", () => {
  expect(canPost("", [])).toBe(false);
  expect(canPost("   ", [])).toBe(false);
  expect(canPost("hi", [])).toBe(true);
  expect(canPost("", [upload("a", "done", "f1")])).toBe(true);
  expect(canPost("", [upload("a", "failed")])).toBe(false);
  expect(canPost("hi", [upload("a", "uploading")])).toBe(false);
  expect(canPost("hi", [upload("a", "done", "f1"), upload("b", "failed")])).toBe(true);
});

test("only uploaded files are posted, in chip order", () => {
  expect(postedFileIds([upload("a", "done", "f1"), upload("b", "failed"), upload("c", "uploading"), upload("d", "done", "f4")])).toEqual(["f1", "f4"]);
});

test("an update takes at most 10 files", () => {
  const files = Array.from({ length: 4 }, (_, i) => new File(["x"], `${i}.txt`));
  expect(fitUploads(0, files)).toEqual({ take: files, tooMany: false });
  expect(fitUploads(8, files)).toEqual({ take: files.slice(0, 2), tooMany: true });
  expect(fitUploads(10, files)).toEqual({ take: [], tooMany: true });
});

test("pasting keeps only images", () => {
  const png = new File(["x"], "image.png", { type: "image/png" });
  expect(pastedImages([png, new File(["x"], "a.txt", { type: "text/plain" })])).toEqual([png]);
  expect(pastedImages([])).toEqual([]);
});

test("a file-only update says how many files it attached", () => {
  expect(fileSummary(1)).toBe("attached 1 file");
  expect(fileSummary(3)).toBe("attached 3 files");
});

test("a failed upload says so, or gives the refusal's own reason", () => {
  expect(failureText("a.txt", { code: "unknown", message: "The upload failed (500)." })).toEqual({ message: "Couldn't upload a.txt.", retry: true });
  expect(failureText("big.bin", { code: "invalid", message: "big.bin is over 25 MB" })).toEqual({ message: "big.bin is over 25 MB", retry: false });
});

test("a posted update's images come first, then the other files", () => {
  const png = file("p", { mime: "image/png" });
  const pdf = file("d", { mime: "application/pdf" });
  const gif = file("g", { mime: "image/gif" });
  expect(splitAttachments([png, pdf, gif])).toEqual({ images: [png, gif], others: [pdf] });
});

test("the Files tab says where each file is", () => {
  const columns = [{ id: "c1", title: "Contracts" }];
  expect(fileSource(file("a", { columnId: "c1" }), columns)).toBe("In Contracts");
  expect(fileSource(file("b", { columnId: "c9" }), columns)).toBe("In a Files column");
  expect(fileSource(file("c", { commentId: "m1" }), columns)).toBe("In an update");
  expect(fileSource(file("d"), columns)).toBe("On this item");
});

test("fileSource: a file that came with an email", () => {
  expect(fileSource(file("e", { emailMessageId: "e1" }), [])).toBe("In an email");
});
