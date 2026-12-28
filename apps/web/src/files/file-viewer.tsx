"use client";

import { type FileKind, fileKind, isTextKind } from "@tuesday/core/file-kind";
import { DownloadIcon, PencilIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { setBoardUrl } from "@/board/url-actions";
import { linksOf, withAllLinks } from "@/docs/links";
import { timeAgo } from "@/lib/time";
import type { FileInfo } from "@/lib/types";
import { undoLatest, undoToast } from "@/lib/undo";
import { FileBody, type FileText, Notice } from "./file-body";
import { reach } from "./reach";
import { formatSize } from "./upload";
import { closeFileViewer, type FileSource, sourceFor } from "./viewer-store";

// The editor is large, so it loads when someone edits.
const FileEditor = dynamic(() => import("./file-editor").then((m) => m.FileEditor), { ssr: false, loading: () => <Notice>Loading…</Notice> });

type Loaded = { file: FileInfo; kind: FileKind; stored: FileText | null } | { error: string };

async function load(fileId: string, { call }: FileSource): Promise<Loaded> {
  const found = await reach(call("files.get", { fileId }));
  if (!found.ok) return { error: found.code === "not_found" || found.code === "invalid" ? "This file isn't available." : found.message };
  const kind = fileKind(found.data.mime, found.data.name);
  if (!isTextKind(kind)) return { file: found.data, kind, stored: null };
  const read = await reach(call("files.getText", { fileId }));
  // Named like text but isn't: it can still be downloaded.
  if (!read.ok) return read.code === "invalid" ? { file: found.data, kind: "none", stored: null } : { error: read.message };
  const { file, text, truncated, editable } = read.data;
  const links = kind !== "markdown" ? {} : await withAllLinks(text, linksOf([]), async (itemIds) => {
    const res = await reach(call("docs.links", { itemIds }));
    return res.ok ? res.data.links : [];
  });
  return { file, kind, stored: { text, truncated, editable, links } };
}

function FileWindow({ fileId, isDirty, onDirty, editing, setEditing, saving, setSaving, onCancel }: {
  fileId: string; isDirty(): boolean; onDirty(dirty: boolean): void; editing: boolean; setEditing(editing: boolean): void;
  saving: boolean; setSaving(saving: boolean): void; onCancel(): void;
}) {
  const router = useRouter();
  const [source] = useState(() => sourceFor(fileId));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const run = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++run.current;
    const next = await load(fileId, source);
    // Only the newest load counts, and never over text being written: showing it would start the editor again.
    if (mine === run.current && !isDirty()) setLoaded(next);
  }, [fileId, source, isDirty]);
  // Loads the file when it opens and again each time editing ends: it may have been saved or undone meanwhile, and items
  // linked while editing get their names.
  useEffect(() => {
    if (!editing) void refresh();
    return () => {
      run.current++; // drops a load still on its way
    };
  }, [editing, refresh]);

  const ready = loaded && "file" in loaded ? loaded : null;
  const file = ready?.file;

  function saved(next: FileInfo, text: string) {
    if (!ready?.stored) return;
    setLoaded({ ...ready, file: next, stored: { ...ready.stored, text } });
    setEditing(false);
    onDirty(false);
    router.refresh(); // the page under the viewer lists the file's size
    undoToast(`Saved ${next.name}`, async () => {
      const now = await source.call("files.get", { fileId });
      if (!now.ok) return now;
      // The newest save would be someone else's.
      if (now.data.updatedAt !== next.updatedAt) return { ok: false, code: "conflict", message: "This file was saved again since, so it can't be undone here." };
      const undone = await undoLatest(fileId, "files.updateText", source.call);
      // With new unsaved changes, the editor keeps them: saving then says the file changed.
      if (undone.ok) router.refresh();
      if (undone.ok && !isDirty()) await refresh();
      return undone;
    }, "success");
  }

  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-1 border-b pr-2 pl-4">
        <DialogTitle className="min-w-0 truncate text-sm font-semibold" title={file?.name}>{file?.name ?? "File"}</DialogTitle>
        {file ? (
          <span className="ml-2 shrink-0 text-xs tabular-nums text-muted-foreground max-sm:hidden">
            {formatSize(file.size)} · {file.updatedAt === file.createdAt ? "Added" : "Edited"} {timeAgo(file.updatedAt)}
          </span>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {ready?.stored?.editable && !editing ? (
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><PencilIcon />Edit</Button>
          ) : null}
          {file && !source.otherTeam ? (
            <Button asChild size="sm" variant="ghost"><a href={file.downloadPath}><DownloadIcon />Download</a></Button>
          ) : null}
          <DialogClose asChild><Button size="icon-sm" variant="ghost" aria-label="Close"><XIcon /></Button></DialogClose>
        </div>
      </header>
      {!loaded ? <Notice>Loading…</Notice> : null}
      {loaded && "error" in loaded ? <Notice>{loaded.error}</Notice> : null}
      {ready && editing && ready.stored ? (
        <FileEditor
          key={ready.file.updatedAt}
          file={ready.file}
          text={ready.stored.text}
          links={ready.stored.links}
          call={source.call}
          saving={saving}
          setSaving={setSaving}
          onDirty={onDirty}
          onSaved={saved}
          onCancel={onCancel}
          onReload={() => {
            setEditing(false);
            onDirty(false);
          }}
        />
      ) : null}
      {ready && !editing ? <FileBody file={ready.file} kind={ready.kind} stored={ready.stored} otherTeam={source.otherTeam} /> : null}
    </>
  );
}

/** Shows the file in ?file=<id> over whatever page is open. Mounted once, in the app's shell; FileLink opens it. */
export function FileViewer() {
  const wanted = useSearchParams().get("file");
  const [shown, setShown] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // What to do once the unsaved changes are dropped: close the viewer, or only stop editing.
  const [asking, setAsking] = useState<"close" | "stop" | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = useRef(false);
  const onDirty = useCallback((next: boolean) => {
    dirty.current = next;
    if (!next) setAsking(null); // saved while the question was open
  }, []);
  const isDirty = useCallback(() => dirty.current, []);

  // The address decides which file shows, but Back doesn't drop unsaved changes without asking.
  useEffect(() => {
    if (wanted === shown) return;
    if (shown && dirty.current) {
      setBoardUrl({ file: shown }, "push");
      setAsking("close");
      return;
    }
    setShown(wanted);
    setEditing(false);
  }, [wanted, shown]);

  function leave(how: "close" | "stop") {
    dirty.current = false;
    setEditing(false);
    if (how === "close") closeFileViewer();
  }
  function ask(how: "close" | "stop") {
    if (saving) return;
    if (dirty.current) setAsking(how);
    else leave(how);
  }

  return (
    <>
      <Dialog open={shown !== null} onOpenChange={(open) => { if (!open) ask("close"); }}>
        {shown ? (
          <DialogContent
            showCloseButton={false}
            aria-describedby={undefined}
            // Escape closes the editor's item picker, not the file being written.
            onEscapeKeyDown={(e) => { if (editing) e.preventDefault(); }}
            // The "Saved" message sits outside the dialog, and its Undo must not close it.
            onInteractOutside={(e) => { if ((e.target as Element | null)?.closest?.("[data-sonner-toaster]")) e.preventDefault(); }}
            className="flex h-[calc(100dvh-4rem)] flex-col gap-0 overflow-hidden bg-background p-0 max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none sm:max-w-[min(64rem,calc(100%-4rem))]"
          >
            <FileWindow key={shown} fileId={shown} isDirty={isDirty} onDirty={onDirty} editing={editing} setEditing={setEditing} saving={saving} setSaving={setSaving} onCancel={() => ask("stop")} />
          </DialogContent>
        ) : null}
      </Dialog>
      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
            <AlertDialogDescription>What you changed in this file isn't saved.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={saving} onClick={() => leave(asking ?? "stop")}>Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
