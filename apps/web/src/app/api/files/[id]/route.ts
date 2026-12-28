import type { NextRequest } from "next/server";
import { getCallerFromBearer } from "@/lib/bearer";
import { getCaller, openFile, storage } from "@/lib/core";
import { toFailure } from "@/lib/to-failure";
import { contentDisposition, inlineType } from "@/server/download";
import { textFailure } from "@/server/route-result";

export const dynamic = "force-dynamic";

const notFound = { ok: false, code: "not_found", message: "File not found" } as const;

// Downloads: openFile (files.get) checks the team and access, then the bytes stream from storage. Agents may use a Bearer token.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const caller = (await getCaller(request.headers)) ?? (await getCallerFromBearer(request.headers, "api"));
  if (!caller) return textFailure({ ok: false, code: "unauthorized", message: "Sign in to download this file." });
  const opened = await openFile(caller, id).catch((err: unknown) => toFailure(err));
  // A malformed id is "invalid" in core; for a download both mean "no such file".
  if ("ok" in opened) return textFailure(opened.code === "invalid" ? notFound : opened);
  const { file, storageKey } = opened;
  const inlineAs = request.nextUrl.searchParams.get("inline") === "1" ? inlineType(file) : null;
  const contentType = inlineAs ?? (file.mime || "application/octet-stream");
  const disposition = contentDisposition(file.name, inlineAs !== null);
  if (storage.presignGet) {
    // R2: the browser fetches the bytes from R2's own host (free egress, and never served from tuesdaywork.com).
    let location: string;
    try {
      location = await storage.presignGet(storageKey, { contentType, contentDisposition: disposition, expiresIn: 300 });
    } catch (err) {
      console.error("[tuesday] presigning a download failed", err);
      return textFailure({ ok: false, code: "unknown", message: "Something went wrong" });
    }
    return new Response(null, { status: 302, headers: { location, "cache-control": "private, no-store" } });
  }
  let body: ReadableStream<Uint8Array> | null;
  try {
    body = await storage.get(storageKey);
  } catch (err) {
    console.error("[tuesday] reading a stored file failed", err);
    return textFailure({ ok: false, code: "unknown", message: "Something went wrong" });
  }
  if (!body) return textFailure(notFound);
  return new Response(body, {
    headers: {
      "content-type": contentType,
      "content-length": String(file.size),
      "content-disposition": disposition,
      "x-content-type-options": "nosniff",
      // Chrome's PDF viewer doesn't run in a sandbox. A PDF can't script this origin, and only Tuesday may frame it.
      "content-security-policy": inlineAs === "application/pdf" ? "frame-ancestors 'self'" : "sandbox",
      "cache-control": "private, no-cache",
    },
  });
}
