"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

interface TurnstileApi {
  render(box: HTMLElement, options: { sitekey: string; size: "flexible"; theme: "light" | "dark"; callback(token: string): void; "expired-callback"(): void }): string | undefined;
  remove(id: string): void;
}
const api = () => (window as { turnstile?: TurnstileApi }).turnstile;

/**
 * Cloudflare Turnstile's "not a bot" check. Inside a form it adds its own hidden field; onToken also gets the token ("" when
 * it expires). Drawn by hand, not by Cloudflare's page scan, which misses a page reached without a full load. A token
 * works once: change the key to get a new one.
 */
export function Turnstile({ siteKey, onToken }: { siteKey: string; onToken?: (token: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const tell = useRef(onToken);
  const [ready, setReady] = useState(false);
  useEffect(() => { tell.current = onToken; });
  useEffect(() => {
    if (!ready || !box.current) return;
    const id = api()?.render(box.current, {
      sitekey: siteKey, size: "flexible",
      // The page's theme, not the computer's: the site is always light.
      theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
      callback: (t) => tell.current?.(t), "expired-callback": () => tell.current?.(""),
    });
    return () => { if (id) api()?.remove(id); };
  }, [ready, siteKey]);
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={() => setReady(true)} />
      <div ref={box} />
    </>
  );
}
