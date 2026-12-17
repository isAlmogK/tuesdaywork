import { fileKey } from "@tuesday/core";
import type { NextRequest } from "next/server";
import { getCallerFromBearer } from "@/lib/bearer";
import { call, getCaller, storage } from "@/lib/core";
import { toFailure } from "@/lib/to-failure";
import { contentDisposition, isInlineImage } from "@/server/download";
import { textFailure } from "@/server/route-result";

export const dynamic = "force-dynamic";

const notFound = { ok: false, code: "not_found", message: "File not found" } as const;

// Downloads: files.get checks the team and access, then the bytes stream from storage. Agents may use a Bearer token.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const caller = (await getCaller(request.headers)) ?? (await getCallerFromBearer(request.headers, "api"));
  if (!caller) return textFailure({ ok: false, code: "unauthorized", message: "Sign in to download this file." });
  const file = await call(caller, "files.get", { fileId: id }).catch((err: unknown) => toFailure(err));
  // A malformed id is "invalid" in core; for a download both mean "no such file".
  if ("ok" in file) return textFailure(file.code === "invalid" ? notFound : file);
  const inline = request.nextUrl.searchParams.get("inline") === "1" && isInlineImage(file.mime);
  if (storage.presignGet) {
    // R2: the browser fetches the bytes from R2's own host (free egress, and never served from tuesdaywork.com).
    let location: string;
    try {
      location = await storage.presignGet(fileKey(file.id), {
        contentType: file.mime || "application/octet-stream", contentDisposition: contentDisposition(file.name, inline), expiresIn: 300,
      });
    } catch (err) {
      console.error("[tuesday] presigning a download failed", err);
      return textFailure({ ok: false, code: "unknown", message: "Something went wrong" });
    }
    return new Response(null, { status: 302, headers: { location, "cache-control": "private, no-store" } });
  }
  let body: ReadableStream<Uint8Array> | null;
  try {
    body = await storage.get(fileKey(file.id));
  } catch (err) {
    console.error("[tuesday] reading a stored file failed", err);
    return textFailure({ ok: false, code: "unknown", message: "Something went wrong" });
  }
  if (!body) return textFailure(notFound);
  return new Response(body, {
    headers: {
      "content-type": file.mime || "application/octet-stream",
      "content-length": String(file.size),
      "content-disposition": contentDisposition(file.name, inline),
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "cache-control": "private, no-cache",
    },
  });
}
