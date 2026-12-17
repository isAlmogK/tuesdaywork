"use client";

import { MapPinIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useUiCall } from "@/lib/call-context";
import type { Place } from "@/lib/types";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { isLocation, osmUrl, typedLocation, type LocationValue } from "./value";

function LocationCell({ value }: CellProps<LocationValue>) {
  if (!isLocation(value)) return null;
  return (
    <div className="flex h-full min-w-0 items-center gap-1 px-cell">
      <a
        href={osmUrl(value)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${value.address} in OpenStreetMap`}
        onClick={(e) => e.stopPropagation()}
        className="shrink-0 text-muted-foreground hover:text-foreground"
      >
        <MapPinIcon className="size-3.5" />
      </a>
      <span className="truncate text-sm" title={value.address}>{value.address}</span>
    </div>
  );
}

type Search = { status: "idle" | "searching" | "done" | "error"; results: Place[]; message?: string };

// Searches on Enter only: OpenStreetMap's Nominatim doesn't allow search-as-you-type.
function LocationEditor({ value, onCommit, onCancel }: EditorProps<LocationValue>) {
  const { call } = useUiCall();
  const [text, setText] = useState(value?.address ?? "");
  const [search, setSearch] = useState<Search>({ status: "idle", results: [] });

  async function run() {
    const q = text.trim();
    if (q.length < 2 || search.status === "searching") return;
    setSearch({ status: "searching", results: [] });
    const res = await call("locations.search", { query: q });
    setSearch(res.ok ? { status: "done", results: res.data.results } : { status: "error", results: [], message: res.message });
  }

  const typed = typedLocation(text);
  return (
    <PopoverEditor onClose={() => onCancel()} className="w-80 space-y-2 p-2">
      <Input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          void run();
        }}
        placeholder="Address or place, then Enter"
        aria-label="Address or place"
      />
      {search.status === "searching" ? <p className="text-xs text-muted-foreground">Searching…</p> : null}
      {search.status === "error" ? <p className="text-xs text-muted-foreground">{search.message}</p> : null}
      {search.status === "done" && search.results.length === 0 ? <p className="text-xs text-muted-foreground">No places found.</p> : null}
      {search.results.length ? (
        <ul className="max-h-56 overflow-y-auto">
          {search.results.map((p) => (
            <li key={`${p.lat},${p.lng},${p.address}`}>
              <button type="button" onClick={() => onCommit(p)} className="w-full rounded px-2 py-1 text-left text-sm hover:bg-muted">
                {p.address}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="outline" disabled={!typed} onClick={() => typed && onCommit(typed)}>Save as typed</Button>
        {value ? <Button size="sm" variant="ghost" onClick={() => onCommit(null)}>Clear</Button> : null}
      </div>
      {search.results.length ? (
        <p className="text-xs text-muted-foreground">
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:underline">
            © OpenStreetMap contributors
          </a>
        </p>
      ) : null}
    </PopoverEditor>
  );
}

// Location: an address with optional coordinates; sorts by the address.
export const location: ColumnUi<LocationValue> = {
  Cell: LocationCell,
  Editor: LocationEditor,
  sortValue: (value) => (isLocation(value) ? value.address.toLowerCase() : null),
};
