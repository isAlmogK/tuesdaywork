"use client";

import type { PointerEvent } from "react";
import type { Column } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { clampWidth, widthOf } from "./layout";

/** Drag the right edge of a header to resize. The width shows live and is saved once, on release. */
export function ResizeHandle({ column }: { column: Column }) {
  const api = useBoardApi();

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    const startX = event.clientX;
    const startSettings = column.settings;
    const startWidth = widthOf(column);
    let width = startWidth;
    handle.setPointerCapture(event.pointerId);

    const move = (e: globalThis.PointerEvent) => {
      width = clampWidth(startWidth + e.clientX - startX);
      api.previewColumnSettings(column.id, { ...startSettings, width });
    };
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (width === startWidth) return;
      void api.updateColumn(column.id, { settings: { ...startSettings, width } }).then((ok) => {
        if (!ok) api.previewColumnSettings(column.id, startSettings);
      });
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${column.title}`}
      className="absolute inset-y-0 -right-1 z-[2] w-2 cursor-col-resize touch-none hover:bg-cell-focus/40"
      onPointerDown={onPointerDown}
      onClick={(e) => e.stopPropagation()}
    />
  );
}
