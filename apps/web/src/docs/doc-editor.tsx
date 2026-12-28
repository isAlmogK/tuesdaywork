"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { mentionQuery, type MentionQuery } from "@/board/panel/mentions";
import { ConfirmDelete } from "@/components/confirm-delete";
import { InlineEdit } from "@/components/inline-edit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DropZone, UploadButton } from "@/files/drop-zone";
import { FileLink } from "@/files/file-link";
import { uploadFile } from "@/files/upload";
import { timeAgo } from "@/lib/time";
import type { DocDetail, FileInfo, Item, ItemLink } from "@/lib/types";
import { undoLatest, undoToast } from "@/lib/undo";
import { cn } from "@/lib/utils";
import { uiCall } from "@/server/ui-call";
import { type Draft, SAVE_DELAY_MS, SAVE_LABEL, type SaveState, saveOutcome, warnOnLeave } from "./autosave";
import { caretRect, placeBelow } from "./caret";
import { ExportMenu } from "./export-menu";
import { itemIdsIn, itemLinkMarkdown, replaceQuery } from "./item-links";
import { MAX_LINKS } from "./links";
import { LiveEditor } from "./live-editor";

const MAX_BODY = 200_000;
const MODE_KEY = "tuesday.docMode";
const PICKER_WIDTH = 288; // w-72
const OPTION_HEIGHT = 28;

type Mode = "live" | "markdown";

function storedMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "markdown" ? "markdown" : "live";
  } catch {
    return "live";
  }
}

function storeMode(mode: Mode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // private mode or blocked storage: the choice just isn't remembered
  }
}

export function DocEditor({ initial, files: initialFiles }: { initial: DocDetail; files: FileInfo[] }) {
  const router = useRouter();
  const [doc, setDoc] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [state, setState] = useState<SaveState>("saved");
  const [links, setLinks] = useState<Record<string, ItemLink | null>>(() => Object.fromEntries(initial.links.map((l) => [l.itemId, l])));
  const [files, setFiles] = useState(initialFiles);
  const [mention, setMention] = useState<MentionQuery | null>(null);
  const [matches, setMatches] = useState<Item[]>([]);
  const [active, setActive] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<Mode>("live");
  const [revision, setRevision] = useState(0); // a new value loads the draft into the live editor again
  const [pickerAt, setPickerAt] = useState<{ top: number; left: number } | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);

  // Refs, so the timer and the save always see the latest values.
  const base = useRef(initial.updatedAt); // updatedAt of the last successful save
  const draft = useRef<Draft>({ title: initial.title, body: initial.body });
  const stateRef = useRef<SaveState>("saved");
  const saving = useRef(false);
  const failures = useRef(0); // failed saves in a row, for the retry back-off
  const deleted = useRef(false); // after a delete, late save results are ignored and nothing saves again
  const unmounted = useRef(false); // after leaving, a last save still runs but nothing retries
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const save = useRef<(overwrite?: boolean) => Promise<void>>(async () => {});

  const setSave = useCallback((next: SaveState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const schedule = useCallback((delay = SAVE_DELAY_MS) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void save.current();
    }, delay);
  }, []);

  // One save in flight at a time; it sends the latest draft, and another follows if the draft moved on meanwhile.
  save.current = async (overwrite = false) => {
    if (saving.current || deleted.current) return; // the save in flight schedules another when it ends
    if (stateRef.current === "conflict" && !overwrite) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    saving.current = true;
    const sent = { ...draft.current };
    setSave("saving");
    const res = await uiCall("docs.update", {
      docId: initial.id, title: sent.title, body: sent.body, ...(overwrite ? {} : { expectedUpdatedAt: base.current }),
    });
    saving.current = false;
    if (deleted.current) return;
    if (res.ok) {
      base.current = res.data.updatedAt;
      setDoc(res.data);
    }
    const out = saveOutcome(res, sent, draft.current, failures.current);
    failures.current = out.failures;
    if (out.toast && !res.ok) toast.error(res.message, { description: "Your changes are kept here. Saving will retry." });
    setSave(out.state);
    if (out.retryIn !== null && !unmounted.current) schedule(out.retryIn);
  };

  function edit(next: Partial<Draft>) {
    draft.current = { ...draft.current, ...next };
    if (next.title !== undefined) setTitle(next.title);
    if (next.body !== undefined) setBody(next.body);
    if (stateRef.current === "conflict") return; // no autosave until the user picks Reload or Overwrite
    if (!saving.current) setSave("unsaved");
    schedule();
  }

  useEffect(() => {
    setMounted(true);
    setMode(storedMode());
  }, []);

  function switchMode(next: Mode) {
    if (next === mode) return;
    closePicker();
    setMode(next); // the live editor mounts with the current draft; nothing is saved
    storeMode(next);
  }

  // Warn before leaving with unsaved changes; on client navigation, save what is pending.
  useEffect(() => {
    unmounted.current = false; // Strict Mode runs this effect twice
    const warn = (e: BeforeUnloadEvent) => {
      if (warnOnLeave(stateRef.current)) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      unmounted.current = true;
      if (timer.current) clearTimeout(timer.current);
      const pending = timer.current !== null || stateRef.current === "unsaved";
      timer.current = null;
      if (pending) void save.current();
    };
  }, []);

  // Chips for links that aren't loaded yet.
  useEffect(() => {
    const missing = itemIdsIn(body).filter((id) => !(id in links)).slice(0, MAX_LINKS);
    if (missing.length === 0) return;
    const t = setTimeout(() => {
      void uiCall("docs.links", { itemIds: missing }).then((res) => {
        if (!res.ok) return;
        setLinks((prev) => {
          const next = { ...prev };
          for (const id of missing) next[id] = res.data.links.find((l) => l.itemId === id) ?? null;
          return next;
        });
      });
    }, 300);
    return () => clearTimeout(t);
  }, [body, links]);

  // The @ picker searches items by name.
  const query = mention?.query ?? "";
  useEffect(() => {
    if (!query) {
      setMatches([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      void uiCall("items.search", { query, limit: 8 }).then((res) => {
        if (!live) return;
        setMatches(res.ok ? res.data.items : []);
        setActive(0);
      });
    }, 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  function onBodyChange(e: ChangeEvent<HTMLTextAreaElement>) {
    edit({ body: e.target.value });
    const next = mentionQuery(e.target.value, e.target.selectionStart);
    setMention(next);
    setPickerAt(next ? placePicker(e.target, next.start) : null);
  }

  // The picker goes under the "@", inside the pane.
  function placePicker(area: HTMLTextAreaElement, index: number) {
    const caret = caretRect(area, index);
    return placeBelow(
      { top: caret.top + area.offsetTop, left: caret.left + area.offsetLeft, height: caret.height },
      { width: PICKER_WIDTH, height: 8 * OPTION_HEIGHT + 10 },
      { width: area.offsetWidth, height: area.offsetHeight },
    );
  }

  function closePicker() {
    setMention(null);
    setMatches([]);
  }

  function pick(item: Item) {
    if (!mention) return;
    const caret = textarea.current?.selectionStart ?? draft.current.body.length;
    const next = replaceQuery(draft.current.body, mention.start, caret, `${itemLinkMarkdown(item.name, item.id)} `);
    edit({ body: next.text });
    closePicker();
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(next.caret, next.caret);
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (matches.length === 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      pick(matches[active] ?? matches[0]!);
    } else if (e.key === "Escape") {
      e.preventDefault();
      closePicker();
    }
  }

  async function reload() {
    const res = await uiCall("docs.get", { docId: initial.id });
    if (!res.ok) return void toast.error(res.message);
    base.current = res.data.updatedAt;
    draft.current = { title: res.data.title, body: res.data.body };
    setDoc(res.data);
    setTitle(res.data.title);
    setBody(res.data.body);
    setLinks(Object.fromEntries(res.data.links.map((l) => [l.itemId, l])));
    setRevision((r) => r + 1);
    setSave("saved");
  }

  /** Saves what is pending (Export's PDF reads the saved doc). False when it can't be saved now. */
  async function flush(): Promise<boolean> {
    const until = Date.now() + 10_000;
    while (stateRef.current !== "saved" && stateRef.current !== "conflict" && Date.now() < until) {
      if (saving.current) await new Promise((r) => setTimeout(r, 100));
      else {
        await save.current();
        if (failures.current > 0) return false;
      }
    }
    return stateRef.current === "saved";
  }

  async function attach(list: File[]) {
    for (const file of list) {
      const res = await uploadFile(file, { docId: initial.id });
      if (!res.ok) toast.error(res.message);
      else setFiles((f) => [...f, res.data.file]);
    }
  }

  async function remove() {
    deleted.current = true; // no save starts, and a save in flight is ignored when it returns
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const res = await uiCall("docs.delete", { docId: initial.id });
    if (!res.ok) {
      deleted.current = false;
      if (warnOnLeave(stateRef.current) && stateRef.current !== "conflict") schedule();
      return void toast.error(res.message);
    }
    setSave("saved");
    undoToast(`Deleted “${title}”`, () =>
      undoLatest(initial.id, "docs.delete").then((r) => {
        if (r.ok) {
          router.push(`/docs/${initial.id}`);
          router.refresh();
        }
        return r;
      }),
    );
    router.push(doc.folderId ? `/folders/${doc.folderId}` : "/my-work");
    router.refresh();
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="space-y-1 border-b px-4 py-3 sm:px-6">
        <nav aria-label="Breadcrumb" className="flex flex-wrap gap-1 text-xs text-muted-foreground">
          {doc.path.map((f) => (
            <span key={f.id} className="flex gap-1">
              <Link href={`/folders/${f.id}`} className="hover:underline">{f.name}</Link>
              <span aria-hidden>/</span>
            </span>
          ))}
        </nav>
        {/* Narrow, the mode switch, save state and delete wrap under the title rather than squeezing it. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="min-w-48 flex-1 text-lg font-semibold">
            <InlineEdit value={title} label="Doc title" editOn="click" onSave={(next) => edit({ title: next })} />
          </h1>
          <div role="group" aria-label="Editor mode" className="flex rounded-md border p-0.5 text-xs">
            {(["live", "markdown"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => switchMode(m)}
                className={cn("rounded-sm px-2 py-0.5 text-muted-foreground outline-none transition-colors duration-100 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50", mode === m && "bg-muted font-medium text-foreground")}
              >
                {m === "live" ? "Live" : "Markdown"}
              </button>
            ))}
          </div>
          <span data-testid="save-state" aria-live="polite" className="text-xs text-muted-foreground">{SAVE_LABEL[state]}</span>
          <ExportMenu docId={initial.id} links={links} draft={() => draft.current} flush={flush} />
          <ConfirmDelete label="Delete doc" title={`Delete “${title}”?`} description="You can undo it from the message that follows." onConfirm={() => void remove()} />
        </div>
        <p className="text-xs text-muted-foreground">
          {mounted ? `Edited ${doc.updatedByName ? `by ${doc.updatedByName} ` : ""}${timeAgo(doc.updatedAt)}` : " "}
        </p>
        {state === "conflict" ? (
          <div role="alert" className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
            <span className="flex-1">This doc changed since you opened it.</span>
            <Button size="sm" variant="outline" onClick={() => void reload()}>Reload</Button>
            <Button size="sm" variant="destructive" onClick={() => void save.current(true)}>Overwrite</Button>
          </div>
        ) : null}
      </header>
      {mode === "live" ? (
        <div className="min-h-0 flex-1">
          <LiveEditor key={revision} body={body} links={links} maxLength={MAX_BODY} onChange={(next) => edit({ body: next })} />
        </div>
      ) : (
        <div className="relative min-h-0 flex-1">
          <Textarea
            ref={textarea}
            aria-label="Doc source"
            value={body}
            maxLength={MAX_BODY}
            onChange={onBodyChange}
            onKeyDown={onKeyDown}
            onBlur={closePicker}
            placeholder="Write in markdown. Type @ to link an item."
            className="h-full min-h-64 resize-none rounded-none border-0 px-4 py-4 font-mono text-sm shadow-none focus-visible:ring-0 sm:px-6"
          />
          {matches.length > 0 && pickerAt ? (
            <ul
              role="listbox"
              aria-label="Link an item"
              className="absolute z-50 w-72 rounded-md border bg-popover p-1 shadow-md"
              style={{ top: pickerAt.top, left: pickerAt.left }}
            >
              {matches.map((m, i) => (
                <li
                  key={m.id}
                  role="option"
                  aria-selected={i === active}
                  className={cn("cursor-pointer truncate rounded px-2 py-1 text-sm", i === active && "bg-accent")}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(m);
                  }}
                >
                  {m.name}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
      <DropZone onFiles={(list) => void attach(list)} className="border-t px-6 py-3">
        <div className="flex items-center gap-3">
          <span className="text-sm font-medium">Files</span>
          <UploadButton label="Attach files" onFiles={(list) => void attach(list)} />
        </div>
        {files.length ? (
          <ul aria-label="Attached files" className="mt-2 flex flex-wrap gap-3">
            {files.map((f) => (
              <li key={f.id}><FileLink fileId={f.id} className="text-sm underline-offset-2 hover:underline">{f.name}</FileLink></li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-xs text-muted-foreground">Drop files here to attach them.</p>
        )}
      </DropZone>
    </div>
  );
}
