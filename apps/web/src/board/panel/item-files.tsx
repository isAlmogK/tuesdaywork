"use client";

import { FileIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { formatSize } from "@/files/upload";
import { useUiCall } from "@/lib/call-context";
import { timeAgo } from "@/lib/time";
import type { FileInfo } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { fileSource, isImage } from "./attachments";

/** The Files tab: every file on the item (Files cells, posted updates, left after a move), newest first. */
export function ItemFiles({ itemId }: { itemId: string }) {
  const api = useBoardApi();
  const { call } = useUiCall();
  const [files, setFiles] = useState<FileInfo[] | null>(null);

  useEffect(() => {
    let live = true;
    void call("files.list", { itemId }).then((res) => {
      if (!live) return;
      if (res.ok) setFiles(res.data.files);
      else {
        toast.error(res.message);
        setFiles([]);
      }
    });
    return () => {
      live = false;
    };
  }, [itemId, call]);

  if (files === null) return <p className="pt-3 text-sm text-muted-foreground">Loading…</p>;
  if (files.length === 0) return <p className="pt-3 text-sm text-muted-foreground">No files yet. Add them to an update or a Files column.</p>;
  return (
    <ul aria-label="Files on this item" className="pt-1">
      {files.map((f) => {
        const image = isImage(f.mime);
        const source = fileSource(f, api.board.columns);
        return (
          <li key={f.id} className="border-b border-grid-line last:border-b-0">
            <a
              href={image ? `${f.downloadPath}?inline=1` : f.downloadPath}
              {...(image ? { target: "_blank", rel: "noreferrer" } : {})}
              className="flex min-h-12 items-center gap-3 rounded-md px-1 py-1.5 hover:bg-row-hover"
            >
              <span className="flex size-10 shrink-0 items-center justify-center">
                {image
                  ? <img src={`${f.downloadPath}?inline=1`} alt="" className="size-10 rounded-sm border object-cover" />
                  : <FileIcon className="size-4 text-muted-foreground" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm" title={f.name}>{f.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  <span className="tabular-nums">{formatSize(f.size)}</span>
                  {` · ${source}`}
                </span>
              </span>
              <time dateTime={f.createdAt} className="shrink-0 text-xs tabular-nums text-muted-foreground">{timeAgo(f.createdAt)}</time>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
