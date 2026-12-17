"use client";

import { SearchIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { useView } from "../view/view-context";

export function SearchBox() {
  const { view, setView } = useView();
  // Local text keeps typing smooth; the URL follows on every keystroke and wins when it changes elsewhere (Clear view).
  const [text, setText] = useState(view.search);
  useEffect(() => setText(view.search), [view.search]);
  return (
    <div className="relative">
      <SearchIcon aria-hidden className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setView({ search: e.target.value });
        }}
        placeholder="Search"
        aria-label="Search items"
        className="h-7 w-44 pl-7"
      />
    </div>
  );
}
