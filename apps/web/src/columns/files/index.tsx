"use client";

import { FileIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropZone, UploadButton } from "@/files/drop-zone";
import { FileLink } from "@/files/file-link";
import { isImage } from "@/files/upload";
import type { FileInfo } from "@/lib/types";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { cellFiles } from "./value";

function FileChip({ file }: { file: FileInfo }) {
  return (
    <FileLink
      fileId={file.id}
      title={file.name}
      onClick={(e) => e.stopPropagation()}
      className="flex h-6 min-w-0 shrink-0 items-center gap-1 rounded border px-1 text-xs hover:bg-muted"
    >
      {isImage(file.mime)
        ? <img src={`${file.downloadPath}?inline=1`} alt="" className="size-5 rounded object-cover" />
        : <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />}
      <span className="max-w-32 truncate">{file.name}</span>
    </FileLink>
  );
}

function FilesCell({ value, column, item, ctx }: CellProps<string[]>) {
  return (
    <DropZone onFiles={(list) => void ctx.uploadFiles(item, column, list)} className="flex h-full min-w-0 items-center gap-1 overflow-hidden px-cell">
      {cellFiles(value, ctx.files).map((f) => <FileChip key={f.id} file={f} />)}
    </DropZone>
  );
}

// Uploads and removals go through files.create (the upload route) and files.delete, never onCommit: core refuses
// writes to a Files cell through items.update. The editor closes with onCancel.
function FilesEditor({ value, column, item, ctx, onCancel }: EditorProps<string[]>) {
  const [busy, setBusy] = useState(0);
  const list = cellFiles(value, ctx.files);
  async function add(files: File[]) {
    setBusy((n) => n + files.length);
    try {
      await ctx.uploadFiles(item, column, files);
    } finally {
      setBusy((n) => n - files.length);
    }
  }
  return (
    <PopoverEditor onClose={() => onCancel()} className="w-72 p-2">
      <DropZone onFiles={(files) => void add(files)} className="space-y-2">
        {list.length ? (
          <ul className="space-y-1">
            {list.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-2">
                <FileChip file={f} />
                <Button size="icon-xs" variant="ghost" aria-label={`Remove ${f.name}`} onClick={() => void ctx.removeFile(f.id)}>
                  <XIcon />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">No files yet. Drop files here.</p>
        )}
        <div className="flex items-center justify-between gap-2">
          <UploadButton label="Upload files" onFiles={(files) => void add(files)} />
          <span className="text-xs text-muted-foreground">{busy > 0 ? "Uploading…" : "Up to 25 MB each"}</span>
        </div>
      </DropZone>
    </PopoverEditor>
  );
}

// Files: uploaded file ids; sorts by how many files.
export const files: ColumnUi<string[]> = {
  Cell: FilesCell,
  Editor: FilesEditor,
  sortValue: (value) => (value?.length ? value.length : null),
};
