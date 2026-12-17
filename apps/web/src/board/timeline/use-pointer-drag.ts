"use client";

import { useEffect, useRef, type PointerEvent } from "react";

// A sideways drag for the Timeline's bars, their ends and empty rows. Plain pointer events rather than dnd-kit: a bar
// never moves between drop targets, it follows the pointer by whole days with a live preview.
// A mouse or pen drag starts after 4px of movement. On touch a press of 250ms starts it (moving first scrolls), as
// with dnd-kit's sensor in the Calendar, and the page then stops scrolling until the finger lifts.

const MOUSE_DISTANCE = 4;
const TOUCH_DELAY = 250;
const TOUCH_TOLERANCE = 5;
/** The click that ends a drag comes at once; a later one is a real click (the drag's may never come). */
const CLICK_AFTER_DRAG_MS = 250;

/** Where the press started and where the pointer is now (clientX). */
export interface DragPoint { startX: number; x: number }

export interface DragCallbacks {
  onMove(point: DragPoint): void;
  onEnd(point: DragPoint): void;
  onCancel(): void;
}

interface Press {
  id: number; startX: number; startY: number; touch: boolean; active: boolean; el: HTMLElement;
  timer?: ReturnType<typeof setTimeout>; onKey?: (e: KeyboardEvent) => void;
}

const blockScroll = (e: TouchEvent) => e.preventDefault();

/**
 * Pointer handlers for one draggable element, and `wasDragged`, which a click handler asks so that the click ending a
 * drag doesn't also open the item. Disabled, the handlers do nothing (clicks still work).
 */
export function usePointerDrag(enabled: boolean, callbacks: DragCallbacks) {
  const cb = useRef(callbacks);
  useEffect(() => {
    cb.current = callbacks;
  });
  const press = useRef<Press | null>(null);
  /** When the last drag ended (0: none), so the click that follows it is ignored. */
  const dragged = useRef(0);
  /**
   * Set by Esc while the pointer is still down: the click its release makes (however long it is held) is not a click.
   * Cleared just after that release, or by the next press.
   */
  const swallow = useRef(false);

  const cleanup = () => {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    if (p.el.hasPointerCapture(p.id)) p.el.releasePointerCapture(p.id);
    window.removeEventListener("touchmove", blockScroll);
    if (p.onKey) window.removeEventListener("keydown", p.onKey);
    press.current = null;
  };

  const activate = (p: Press) => {
    p.active = true;
    p.el.setPointerCapture(p.id);
    if (p.touch) window.addEventListener("touchmove", blockScroll, { passive: false });
    // Esc cancels the drag: the bar goes back where it was.
    p.onKey = (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      cleanup();
      swallow.current = true;
      // After the release's click (dispatched right after pointerup), a click is a click again.
      window.addEventListener("pointerup", () => setTimeout(() => {
        swallow.current = false;
      }, 0), { once: true, capture: true });
      cb.current.onCancel();
    };
    window.addEventListener("keydown", p.onKey);
  };

  useEffect(() => cleanup, []);

  return {
    handlers: {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        dragged.current = 0;
        swallow.current = false;
        if (!enabled || e.button !== 0 || press.current) return;
        e.stopPropagation();
        const p: Press = { id: e.pointerId, startX: e.clientX, startY: e.clientY, touch: e.pointerType === "touch", active: false, el: e.currentTarget };
        press.current = p;
        if (p.touch) p.timer = setTimeout(() => activate(p), TOUCH_DELAY);
        else p.el.setPointerCapture(p.id);
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        const p = press.current;
        if (!p || e.pointerId !== p.id) return;
        const moved = Math.hypot(e.clientX - p.startX, e.clientY - p.startY);
        if (!p.active) {
          if (p.touch) {
            // Moving before the press is long enough is a scroll: let it be one.
            if (moved > TOUCH_TOLERANCE) cleanup();
            return;
          }
          if (moved < MOUSE_DISTANCE) return;
          activate(p);
        }
        cb.current.onMove({ startX: p.startX, x: e.clientX });
      },
      onPointerUp(e: PointerEvent<HTMLElement>) {
        const p = press.current;
        if (!p || e.pointerId !== p.id) return;
        const point = { startX: p.startX, x: e.clientX };
        const wasActive = p.active;
        cleanup();
        if (!wasActive) return;
        dragged.current = performance.now();
        cb.current.onEnd(point);
      },
      onPointerCancel(e: PointerEvent<HTMLElement>) {
        const p = press.current;
        if (!p || e.pointerId !== p.id) return;
        const wasActive = p.active;
        cleanup();
        if (wasActive) cb.current.onCancel();
      },
      onLostPointerCapture(e: PointerEvent<HTMLElement>) {
        // The browser took the pointer away mid-drag (not our own release, which clears the press first).
        const p = press.current;
        if (!p || e.pointerId !== p.id || !p.active) return;
        cleanup();
        cb.current.onCancel();
      },
      onContextMenu(e: { preventDefault(): void }) {
        // A long press on touch opens the context menu otherwise.
        if (press.current?.touch) e.preventDefault();
      },
    },
    /** True once right after a drag ended, or for the release of one cancelled with Esc: that click is not a click. */
    wasDragged(): boolean {
      const was = swallow.current || (dragged.current > 0 && performance.now() - dragged.current < CLICK_AFTER_DRAG_MS);
      dragged.current = 0;
      swallow.current = false;
      return was;
    },
  };
}
