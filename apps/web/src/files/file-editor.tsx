"use client";

import { MAX_EDIT_CHARS } from "@tuesday/core/file-kind";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { itemIdsIn } from "@/docs/item-links";
import { linksOf, MAX_LINKS } from "@/docs/links";
import { LiveEditor } from "@/docs/live-editor";
import type { UiCaller } from "@/lib/call-context";
import type { FileInfo, ItemLink } from "@/lib/types";
import { cn } from "@/lib/utils";
import { reach } from "./reach";
import { liveSafe } from "./live-safe";
import { forSaving } from "./markdown-file";

type Mode = "live" | "markdown";

/** Edits a Markdown file. Nothing saves by itself: Save (⌘S) replaces the file's content. */
export function FileEditor({ file, text, links, call, saving, setSaving, onDirty, onSaved, onCancel, onReload }: {
  file: FileInfo;
  text: string;
  links: Record<string, ItemLink | null>;
  call: UiCaller;
  /** While a save runs, nothing can be typed or discarded: what is on screen is what gets saved. */
  saving: boolean;
  setSaving(saving: boolean): void;
  /** Whether there are unsaved changes. */
  onDirty(dirty: boolean): void;
  onSaved(file: FileInfo, text: string): void;
  onCancel(): void;
  /** Drops the changes and loads what someone else saved. */
  onReload(): void;
}) {
  const [start] = useState(() => text.replace(/\r\n/g, "\n"));
  const [draft, setDraft] = useState(start);
  const [liveOff, setLiveOff] = useState(() => !liveSafe(text));
  const [mode, setMode] = useState<Mode>(liveOff ? "markdown" : "live");
  const [tooLong, setTooLong] = useState(false);
  const [picked, setPicked] = useState(links);
  const [conflict, setConflict] = useState(false);
  // Text over the limit isn't in the draft, but it is a change to lose.
  const dirty = tooLong || draft !== start;
  const canSave = dirty && !tooLong && draft.trim() !== "" && !saving;

  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function save(overwrite = false) {
    if (!canSave) return;
    setSaving(true);
    const next = forSaving(draft, text);
    const res = await reach(call("files.updateText", { fileId: file.id, text: next, ...(overwrite ? {} : { expectedUpdatedAt: file.updatedAt }) }));
    setSaving(false);
    if (res.ok) return onSaved(res.data, next);
    if (res.code === "conflict") return setConflict(true);
    toast.error(res.message, { description: "Your changes are kept here." });
  }

  // Names for items linked while editing.
  useEffect(() => {
    const missing = itemIdsIn(draft).filter((id) => !(id in picked)).slice(0, MAX_LINKS);
    if (missing.length === 0) return;
    const t = setTimeout(async () => {
      const res = await reach(call("docs.links", { itemIds: missing }));
      if (!res.ok) return;
      const found = linksOf(res.data.links);
      setPicked((prev) => ({ ...prev, ...Object.fromEntries(missing.map((id) => [id, found[id] ?? null])) }));
    }, 300);
    return () => clearTimeout(t);
  }, [draft, picked, call]);

  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "s") return;
      e.preventDefault();
      void saveRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function switchMode(next: Mode) {
    if (next === mode || tooLong) return;
    // The draft may have gained something the Live editor would drop.
    if (next === "live" && !liveSafe(draft)) return setLiveOff(true);
    setMode(next);
  }

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2">
        <div role="group" aria-label="Editor mode" className="flex rounded-md border p-0.5 text-xs">
          {(["live", "markdown"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              disabled={saving || tooLong || (m === "live" && liveOff)}
              onClick={() => switchMode(m)}
              className={cn("rounded-sm px-2 py-0.5 text-muted-foreground outline-none transition-colors duration-100 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50", mode === m && "bg-muted font-medium text-foreground")}
            >
              {m === "live" ? "Live" : "Markdown"}
            </button>
          ))}
        </div>
        {liveOff ? <p className="text-xs text-muted-foreground">Live is off: it would lose some of this file's formatting.</p> : null}
        {tooLong ? <p className="text-xs text-destructive">This is too long to save. Remove some text.</p> : null}
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="ghost" disabled={saving} onClick={onCancel}>Cancel</Button>
          <Button size="sm" disabled={!canSave} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
        </div>
      </div>
      {conflict ? (
        <div role="alert" className="mx-4 mt-3 flex shrink-0 items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          <span className="flex-1">This file was saved again since you opened it.</span>
          <Button size="sm" variant="outline" disabled={saving} onClick={onReload}>Reload</Button>
          <Button size="sm" variant="destructive" disabled={!canSave} onClick={() => void save(true)}>Overwrite</Button>
        </div>
      ) : null}
      <div className="min-h-0 flex-1">
        {mode === "live" ? (
          <LiveEditor body={draft} links={picked} maxLength={MAX_EDIT_CHARS} onChange={setDraft} onTooLong={setTooLong} readOnly={saving} call={call} label="File content" />
        ) : (
          <Textarea
            aria-label="File source"
            value={draft}
            maxLength={MAX_EDIT_CHARS}
            readOnly={saving}
            onChange={(e) => {
              setDraft(e.target.value);
              setLiveOff(false); // checked again when switching
            }}
            className="h-full resize-none rounded-none border-0 px-4 py-4 font-mono text-sm shadow-none focus-visible:ring-0 sm:px-6"
          />
        )}
      </div>
    </>
  );
}
