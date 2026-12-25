import type { NextRequest } from "next/server";
import { call, getCaller } from "@/lib/core";
import { toFailure } from "@/lib/to-failure";
import { contentDisposition } from "@/server/download";
import { textFailure } from "@/server/route-result";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CHUNK = 64 * 1024;

/** In pieces: Vercel caps a response sent whole at 4.5 MB, and a large board's file is bigger. */
function inChunks(bytes: Uint8Array): ReadableStream<Uint8Array> {
  let at = 0;
  return new ReadableStream({
    pull(controller) {
      if (at >= bytes.length) return controller.close();
      controller.enqueue(bytes.slice(at, at += CHUNK));
    },
  });
}

/** The board menu's Export to CSV. Agents and the CLI call boards.export instead. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const caller = await getCaller(request.headers);
  if (!caller) return textFailure({ ok: false, code: "unauthorized", message: "Sign in to export this board." });
  const file = await call(caller, "boards.export", { boardId: id }).catch((err: unknown) => toFailure(err));
  // A malformed id is "invalid" in core; for a download both mean "no such board".
  if ("ok" in file) return textFailure(file.code === "invalid" ? { ok: false, code: "not_found", message: "Board not found" } : file);
  return new Response(inChunks(new TextEncoder().encode(file.csv)), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": contentDisposition(file.fileName, false),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
