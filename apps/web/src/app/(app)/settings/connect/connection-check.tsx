"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { uiCall } from "@/server/ui-call";
import { connectionRows, firstCallSince } from "./rows";

const CHECK_INTERVAL_MS = 3_000;
const CHECK_TIMEOUT_MS = 10 * 60_000;

type State = { kind: "waiting" } | { kind: "stopped" } | { kind: "connected"; name: string; at: string };

/**
 * Waits for any of the caller's apps or tokens to call Tuesday after the guide opened. openedAt is the server's
 * render time (ISO), so the browser's clock doesn't matter. The first value is kept: later refreshes pass a newer one.
 */
export function ConnectionCheck({ appLabel, openedAt: renderedAt }: { appLabel: string; openedAt: string }) {
  const router = useRouter();
  const [openedAt] = useState(renderedAt);
  const [state, setState] = useState<State>({ kind: "waiting" });
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (state.kind !== "waiting") return;
    const started = Date.now();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      if (cancelled) return;
      if (Date.now() - started > CHECK_TIMEOUT_MS) return setState({ kind: "stopped" });
      if (document.visibilityState === "visible") {
        try {
          const [apps, tokens] = await Promise.all([uiCall("connections.list", {}), uiCall("tokens.list", {})]);
          if (cancelled) return;
          if (!apps.ok || !tokens.ok) return setState({ kind: "stopped" });
          const hit = firstCallSince(openedAt, connectionRows(apps.data.apps, tokens.data.tokens));
          if (hit) {
            setState({ kind: "connected", name: hit.name, at: hit.lastUsedAt });
            router.refresh();
            return;
          }
        } catch {
          if (!cancelled) setState({ kind: "stopped" });
          return;
        }
      }
      timer = setTimeout(() => void tick(), CHECK_INTERVAL_MS);
    }
    timer = setTimeout(() => void tick(), CHECK_INTERVAL_MS);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [state.kind, round, openedAt, router]);

  if (state.kind === "connected") {
    const time = new Date(state.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return <p role="status" className="text-sm font-medium">Connected. {state.name} called Tuesday at {time}.</p>;
  }
  if (state.kind === "stopped") {
    return (
      <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <span>No call from {appLabel} yet.</span>
        <Button size="xs" variant="outline" onClick={() => { setState({ kind: "waiting" }); setRound((r) => r + 1); }}>Check again</Button>
      </div>
    );
  }
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Waiting for the first call from {appLabel}…
    </p>
  );
}
