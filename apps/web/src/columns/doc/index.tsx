"use client";

import { FileTextIcon, PlusIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUiCall } from "@/lib/call-context";
import type { DocSummary } from "@/lib/types";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { cellDocs, docIds, withDoc, withoutDoc } from "./value";

const MAX_DOCS = 20;

export function DocChip({ doc }: { doc: DocSummary }) {
  return (
    <Link
      href={`/docs/${doc.id}`}
      title={doc.title}
      onClick={(e) => e.stopPropagation()}
      className="flex h-6 min-w-0 shrink-0 items-center gap-1 rounded border px-1 text-xs hover:bg-muted"
    >
      <FileTextIcon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="max-w-32 truncate">{doc.title}</span>
    </Link>
  );
}

function DocCell({ value, ctx }: CellProps<string[]>) {
  return (
    <div className="flex h-full min-w-0 items-center gap-1 overflow-hidden px-cell">
      {cellDocs(value, ctx.docs).map((d) => <DocChip key={d.id} doc={d} />)}
    </div>
  );
}

// Adds and removals collect here and save when the popover closes (Esc too: a doc made by New doc already exists).
function DocEditor({ value, item, ctx, onCommit, onCancel }: EditorProps<string[]>) {
  const { call } = useUiCall();
  const [ids, setIds] = useState(() => docIds(value));
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<DocSummary[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      void call("docs.list", { query: q, limit: 20 }).then((res) => { if (res.ok) setResults(res.data.docs); });
    }, 200);
    return () => clearTimeout(timer);
  }, [query, call]);

  function add(d: DocSummary) {
    ctx.rememberDoc(d);
    setIds((list) => withDoc(list, d.id));
    setQuery("");
  }
  async function createNew() {
    setCreating(true);
    try {
      const d = await ctx.createDoc(item);
      if (d) add(d);
    } finally {
      setCreating(false);
    }
  }
  function close() {
    if (JSON.stringify(ids) === JSON.stringify(docIds(value))) return onCancel();
    onCommit(ids.length ? ids : null);
  }

  const shown = cellDocs(ids, ctx.docs);
  const full = ids.length >= MAX_DOCS;
  const picks = results.filter((d) => !ids.includes(d.id));
  return (
    <PopoverEditor onClose={close} className="w-80 space-y-2 p-2">
      {shown.length ? (
        <ul className="space-y-1">
          {shown.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2">
              <DocChip doc={d} />
              <Button size="icon-xs" variant="ghost" aria-label={`Remove ${d.title}`} onClick={() => setIds((list) => withoutDoc(list, d.id))}>
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">No docs yet.</p>
      )}
      {full ? (
        <p className="text-xs text-muted-foreground">A cell holds up to 20 docs.</p>
      ) : (
        <>
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a doc" aria-label="Find a doc" autoFocus />
          {picks.length ? (
            <ul className="max-h-48 overflow-y-auto">
              {picks.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => add(d)} className="w-full truncate rounded px-2 py-1 text-left text-sm hover:bg-muted">
                    {d.title}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <Button size="sm" variant="outline" disabled={creating} onClick={() => void createNew()}>
            <PlusIcon /> {creating ? "Creating…" : "New doc"}
          </Button>
        </>
      )}
    </PopoverEditor>
  );
}

// Doc: doc ids; sorts by the first doc's title.
export const doc: ColumnUi<string[]> = {
  Cell: DocCell,
  Editor: DocEditor,
  sortValue: (value, _column, _item, ctx) => cellDocs(value, ctx.docs)[0]?.title.toLowerCase() ?? null,
};
