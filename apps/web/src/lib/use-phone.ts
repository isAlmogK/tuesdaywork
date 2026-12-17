"use client";

import { useSyncExternalStore } from "react";

// Phones (below 768px, `md`) get the Calendar's agenda, the Timeline's narrow name column and the board's list in place
// of the table. False on the server and on the first client render, so hydration matches.
const PHONE = "(width < 48rem)";
const subscribePhone = (onChange: () => void) => {
  const query = window.matchMedia(PHONE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
export const usePhone = () => useSyncExternalStore(subscribePhone, () => window.matchMedia(PHONE).matches, () => false);
