import type { NextRequest } from "next/server";
import { fileBase } from "@/docs/export";
import { resolveAppUrl } from "@/lib/app-url";
import { call, getCaller, openFile, storage } from "@/lib/core";
import { toFailure } from "@/lib/to-failure";
import { contentDisposition } from "@/server/download";
import { textFailure } from "@/server/route-result";
import { filesFit, teamEntries } from "@/server/team-export";
import { toStream, zipStream } from "@/server/zip";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Settings → Team → Export everything. export.manifest is for admins, so a refusal comes before the download starts. */
export async function GET(request: NextRequest) {
  const caller = await getCaller(request.headers);
  if (!caller) return textFailure({ ok: false, code: "unauthorized", message: "Sign in to export this team." });
  const manifest = await call(caller, "export.manifest", {}).catch((err: unknown) => toFailure(err));
  if ("ok" in manifest) return textFailure(manifest);
  const now = new Date();
  const files = request.nextUrl.searchParams.get("files") === "1" && filesFit(manifest);
  // A file deleted since the manifest was read has no bytes here: the README names it.
  const open = async (id: string) => {
    const opened = await openFile(caller, id).catch((err: unknown) => {
      if (toFailure(err).code === "not_found") return null;
      throw err;
    });
    return opened && storage.get(opened.storageKey);
  };
  const entries = teamEntries({
    call: (name, input) => call(caller, name, input), open, origin: resolveAppUrl(), now,
  }, { files }, manifest);
  return new Response(toStream(zipStream(entries)), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": contentDisposition(`Tuesday ${fileBase(manifest.team.name)} ${now.toISOString().slice(0, 10)}.zip`, false),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-store",
    },
  });
}
