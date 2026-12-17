"use client";

import { ChevronRightIcon, FileUpIcon, LayoutGridIcon, PlugIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { HeroBoardDemo } from "@/components/site/demos/hero-board";
import { Button } from "@/components/ui/button";
import type { Result } from "@/lib/result";
import { cn } from "@/lib/utils";
import { createFirstBoard, createSampleBoard } from "@/server/sample-board";
import { uiCall } from "@/server/ui-call";

type Busy = "import" | "sample" | "empty";

const BUSY_TEXT: Record<Busy, string> = {
  import: "Opening import…",
  sample: "Building your board…",
  empty: "Making your board…",
};

// One bordered list with hairlines between rows: each row is the whole target, at least 64px tall.
const ROW = "flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors duration-150 hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-disabled:pointer-events-none disabled:pointer-events-none";

/** A row's name is its title and its description the hint (ids `<base>-t` and `<base>-d`). */
const named = (base: string) => ({ "aria-labelledby": `${base}-t`, "aria-describedby": `${base}-d` });

function ChoiceBody({ icon: Icon, title, hint, base }: { icon: LucideIcon; title: string; hint: string; base: string }) {
  return (
    <>
      <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span id={`${base}-t`} className="text-sm font-medium">{title}</span>
        <span id={`${base}-d`} className="text-xs text-muted-foreground">{hint}</span>
      </span>
      <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </>
  );
}

/**
 * My Work for a team with no workspaces yet (and nothing assigned anywhere): three ways to a first board, with the
 * landing page's board demo playing once beside them (under them on narrow screens) as decoration. The sidebar is
 * unchanged, so New workspace still works from there.
 */
export function FirstRun({ canImport }: {
  /** Settings → Import is for admins; members don't get the Import row. */
  canImport: boolean;
}) {
  const router = useRouter();
  const id = useId();
  const [busy, setBusy] = useState<Busy | null>(null);
  // A ref as well as state, so a double click can't start a second run before the first render lands.
  const running = useRef(false);

  async function run(kind: Busy, work: () => Promise<Result<string>>, failed: string) {
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    let res: Result<string>;
    try {
      res = await work();
    } catch {
      // The call itself can fail (a dropped connection, a deploy in between) even though the function never throws.
      res = { ok: false, code: "unknown", message: "Check your connection and try again." };
    }
    if (res.ok) {
      // Stays busy while the next page loads; the refresh brings the new workspace into the sidebar.
      router.push(res.data);
      router.refresh();
      return;
    }
    running.current = false;
    setBusy(null);
    toast.error(`${failed} ${res.message}`);
    // Anything made before the failure (a workspace, part of a board) shows in the sidebar.
    router.refresh();
  }

  const toBoard = (create: () => Promise<Result<{ boardId: string }>>) => async (): Promise<Result<string>> => {
    const res = await create();
    return res.ok ? { ok: true, data: `/boards/${res.data.boardId}` } : res;
  };
  // Import needs a workspace to put the board in, and this team has none yet.
  const toImport = async (): Promise<Result<string>> => {
    const res = await uiCall("workspaces.create", { name: "My workspace" });
    return res.ok ? { ok: true, data: "/settings/import" } : res;
  };

  const hint = (kind: Busy, text: string) => (busy === kind ? BUSY_TEXT[kind] : text);
  const off = busy !== null;
  // While one choice runs, the others dim; the running one keeps full ink so its "…" reads clearly.
  const row = (kind?: Busy) => cn(ROW, off && busy !== kind && "opacity-50");

  return (
    <div className="mx-auto flex max-w-160 flex-col gap-8 py-8 xl:max-w-none xl:flex-row xl:items-start xl:gap-12">
      <section aria-labelledby={`${id}-title`} className="w-full xl:w-104 xl:shrink-0">
        <h2 id={`${id}-title`} className="text-xl font-semibold">Start your first board</h2>
        <p className="mt-1 text-sm text-muted-foreground">Pick a way in. You can do the others later.</p>
        <ul aria-busy={off} className="mt-6 divide-y overflow-hidden rounded-lg border">
          {canImport ? (
            <li>
              <button type="button" className={row("import")} disabled={off} {...named(`${id}-import`)}
                onClick={() => void run("import", toImport, "Couldn't open import.")}>
                <ChoiceBody icon={FileUpIcon} title="Import from monday" hint={hint("import", "Bring a board in from an Excel or CSV export.")} base={`${id}-import`} />
              </button>
            </li>
          ) : null}
          <li>
            <button type="button" className={row("sample")} disabled={off} {...named(`${id}-sample`)}
              onClick={() => void run("sample", toBoard(createSampleBoard), "Couldn't build the sample board.")}>
              <ChoiceBody icon={LayoutGridIcon} title="Start with a sample board" hint={hint("sample", "A small product launch, to see how boards work.")} base={`${id}-sample`} />
            </button>
          </li>
          <li>
            <Link href="/settings/connect" className={row()} {...named(`${id}-connect`)}
              aria-disabled={off || undefined} tabIndex={off ? -1 : undefined} onClick={(e) => { if (off) e.preventDefault(); }}>
              <ChoiceBody icon={PlugIcon} title="Connect your AI" hint="Let Claude, Cursor or Codex work on your boards." base={`${id}-connect`} />
            </Link>
          </li>
        </ul>
        <Button variant="link" className="mt-2 h-auto px-0 py-1 pointer-coarse:h-11 pointer-coarse:py-0" disabled={off}
          onClick={() => void run("empty", toBoard(createFirstBoard), "Couldn't make the board.")}>
          {busy === "empty" ? BUSY_TEXT.empty : "Start with an empty board"}
        </Button>
        {/* Says what is happening while a choice runs. */}
        <p role="status" className="sr-only">{busy ? BUSY_TEXT[busy] : ""}</p>
      </section>
      {/* Decoration: hidden from screen readers and out of the tab order. It plays once, and shows its end state under
          reduced motion. */}
      <div aria-hidden inert className="w-full min-w-0 xl:flex-1">
        <HeroBoardDemo compact />
      </div>
    </div>
  );
}
