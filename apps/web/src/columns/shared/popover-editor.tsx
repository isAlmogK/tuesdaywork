"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * A popover anchored to the cell being edited. onClose(true) after Esc (cancel),
 * onClose(false) after a click outside (editors that collect several choices commit then). Called once.
 */
export function PopoverEditor({ children, onClose, className }: { children: ReactNode; onClose(cancelled: boolean): void; className?: string }) {
  const cancelled = useRef(false);
  const closed = useRef(false);
  const anchor = useRef<HTMLSpanElement>(null);
  // Set by a press inside the content, nested portals (a colour menu) included: React events follow the React tree.
  const pressInside = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    onCloseRef.current(cancelled.current);
  };

  // Radix closes only once an outside click bubbles up to the document, and grid cells stop their click, so a click on
  // another cell opened that cell's editor without closing this one, and its picks were lost. Catch that click on its
  // way down instead (before the cell sees it). Where the press began decides, as in Radix; a click on this editor's
  // own cell is left to Radix, which closes it (closing it here would let the cell's click open it again).
  useEffect(() => {
    let pressedOutside = false;
    const onPressStart = () => {
      pressedOutside = false;
      pressInside.current = false;
    };
    const onPress = (event: PointerEvent) => {
      const cell = anchor.current?.parentElement;
      const onCell = !!cell && event.target instanceof Node && cell.contains(event.target);
      pressedOutside = !pressInside.current && !onCell;
    };
    const onClick = () => {
      if (pressedOutside) close();
    };
    document.addEventListener("pointerdown", onPressStart, true);
    document.addEventListener("pointerdown", onPress);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("pointerdown", onPressStart, true);
      document.removeEventListener("pointerdown", onPress);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  return (
    <Popover open onOpenChange={(open) => { if (!open) close(); }}>
      <PopoverAnchor asChild>
        <span ref={anchor} aria-hidden className="pointer-events-none absolute inset-0" />
      </PopoverAnchor>
      <PopoverContent
        align="start"
        className={cn("w-64 p-1", className)}
        onEscapeKeyDown={() => {
          cancelled.current = true;
        }}
        onPointerDownCapture={() => {
          pressInside.current = true;
        }}
        // The popover is portaled, but React events still bubble to the cell and the grid.
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
