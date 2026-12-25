"use client";

import { DownloadIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatSize } from "@/files/upload";

/** The team's export: a plain link, so the browser shows the download and can stop it. */
export function ExportTeam({ files, bytes, fits }: { files: number; bytes: number; fits: boolean }) {
  const [withFiles, setWithFiles] = useState(fits && files > 0);
  const size = `${files} ${files === 1 ? "file" : "files"}, ${formatSize(bytes)}`;
  return (
    <div className="space-y-3">
      {files > 0 ? (
        <label className="flex items-start gap-2 pointer-coarse:min-h-11 pointer-coarse:items-center">
          <Checkbox checked={withFiles} disabled={!fits} onCheckedChange={(v) => setWithFiles(v === true)} className="mt-0.5 pointer-coarse:mt-0" />
          <span>
            Include uploaded files <span className="text-muted-foreground">({size})</span>
            {fits ? null : <span className="block text-muted-foreground">Too much for one download. Boards, docs and records still export.</span>}
          </span>
        </label>
      ) : null}
      <Button asChild variant="outline" className="pointer-coarse:h-11">
        <a href={withFiles ? "/api/export?files=1" : "/api/export"}><DownloadIcon /> Export everything</a>
      </Button>
    </div>
  );
}
