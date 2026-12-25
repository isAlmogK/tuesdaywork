"use client";

import { useEffect } from "react";

/** Opens the print dialog once the page's fonts are in. */
export function PrintWhenReady() {
  useEffect(() => {
    let live = true;
    void document.fonts.ready.then(() => { if (live) window.print(); });
    return () => { live = false; };
  }, []);
  return null;
}
