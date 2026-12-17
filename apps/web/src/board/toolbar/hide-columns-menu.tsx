"use client";

import { EyeOffIcon } from "lucide-react";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toggleId } from "@/columns/shared/labels";
import type { Column } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { useView } from "../view/view-context";
import { ToolbarButton } from "./toolbar-button";

export function HideColumnsMenu() {
  const api = useBoardApi();
  const { view, setView } = useView();
  const hidden = new Set(view.hidden);
  const count = [...api.itemColumns, ...api.subitemColumns].filter((c) => hidden.has(c.id)).length;
  const list = (title: string, columns: Column[]) =>
    columns.length ? (
      <>
        <DropdownMenuLabel>{title}</DropdownMenuLabel>
        {columns.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={!hidden.has(c.id)}
            onSelect={(e) => e.preventDefault()} // keep the menu open to toggle several
            onCheckedChange={() => setView({ hidden: toggleId(view.hidden, c.id) })}
          >
            {c.title}
          </DropdownMenuCheckboxItem>
        ))}
      </>
    ) : null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <ToolbarButton icon={<EyeOffIcon />} label="Hide" count={count} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
        {list("Columns", api.itemColumns)}
        {api.subitemColumns.length ? <DropdownMenuSeparator /> : null}
        {list("Subitem columns", api.subitemColumns)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
