"use client";

import type { ComponentProps } from "react";
import { useUiCall } from "@/lib/call-context";
import { openFileViewer } from "./viewer-store";

/** A link that opens a file in the viewer. A click with a modifier key opens it in a new tab, like any link. */
export function FileLink({ fileId, onClick, ...rest }: Omit<ComponentProps<"a">, "href"> & { fileId: string }) {
  const source = useUiCall();
  return (
    <a
      {...rest}
      href={`?file=${fileId}`}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        openFileViewer(fileId, source);
      }}
    />
  );
}
