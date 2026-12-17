"use client";

import type { TeamRef } from "@tuesday/core/my-work-merge";
import { CheckIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { solidColor } from "@/columns/shared/label-colors";
import { TeamTag } from "@/components/team-tag";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { uiCallAs } from "@/server/ui-call";
import { shutdownSummary } from "./shutdown-summary";
import { filterWork } from "./team-filter";
import type { MyWorkApi } from "./use-my-work";

type Named = { id: string; name: string; teamName: string };
type Review = { teams: TeamRef[]; done: Named[]; unfinished: Named[] };
/** The closing step: what the teams that shut down finished, and how many items moved. */
type Closing = { done: Named[]; moved: number; failed: string[] };

/** The closing step lists this many done items, then "and N more". */
const CLOSING_LIST = 8;

export function ShutdownDialog({ api, teamFilter, autoOpen = false, onClosed }: {
  api: MyWorkApi; teamFilter: string;
  /** Opens on mount (or when it turns true) as a click on Shut down does: My Work's ?do=shutdown. */
  autoOpen?: boolean;
  /** Called whenever the dialog closes. */
  onClosed?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [closing, setClosing] = useState<Closing | null>(null);
  // Whether it is open right now, for a confirm that finishes after the dialog was closed.
  const isOpen = useRef(false);

  function close() {
    isOpen.current = false;
    setOpen(false);
    onClosed?.();
  }
  async function start(next: boolean) {
    if (!next) {
      close();
      // Closing the last step reloads My Work as today: moved items leave and Focus is picked again.
      if (closing) {
        setClosing(null);
        void api.reload({ refocus: true });
      }
      return;
    }
    isOpen.current = true;
    setOpen(true);
    setReview(null);
    setClosing(null);
    const parts = filterWork(api.work, teamFilter).parts;
    if (parts.length === 0) {
      toast.error("Couldn't load your teams. Try again.");
      return close();
    }
    const results = await Promise.all(parts.map(async (p) => ({ team: p.team, res: await uiCallAs(p.team.id, "myWork.shutdown", {}) })));
    const found: Review = { teams: [], done: [], unfinished: [] };
    for (const { team, res } of results) {
      if (!res.ok) { toast.error(`Couldn't shut down ${team.name}.`); continue; }
      found.teams.push(team);
      found.done.push(...res.data.done.map((d) => ({ ...d, teamName: team.name })));
      found.unfinished.push(...res.data.unfinished.map((u) => ({ ...u, teamName: team.name })));
    }
    if (found.teams.length) return void setReview(found);
    close();
  }

  // A link (?do=shutdown) opens it once per request, not again on a re-render or after it closes.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoOpen) { autoStarted.current = false; return; }
    if (autoStarted.current) return;
    autoStarted.current = true;
    void start(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new request reruns it; start reads the current work
  }, [autoOpen]);

  async function confirm() {
    if (!review) return;
    // Only the teams whose review is on screen: a team that failed to load never showed what would move.
    const results = await Promise.all(review.teams.map(async (team) => ({ team, res: await uiCallAs(team.id, "myWork.shutdown", { confirm: true }) })));
    const ended: Closing = { done: [], moved: 0, failed: [] };
    for (const { team, res } of results) {
      if (!res.ok) { toast.error(`Couldn't shut down ${team.name}.`); ended.failed.push(team.name); continue; }
      ended.moved += res.data.unfinished.length;
      ended.done.push(...res.data.done.map((d) => ({ ...d, teamName: team.name })));
    }
    // The dialog stays open on the closing step, and closing it reloads My Work. Closed already: reload now.
    if (results.some((r) => r.res.ok) && isOpen.current) return void setClosing(ended);
    await api.reload({ refocus: true });
  }

  const many = (review?.teams.length ?? 0) > 1;
  const name = (n: Named) => (
    // A block-level row that can shrink, so a long name truncates inside the dialog instead of running past it.
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 truncate" title={n.name}>{n.name}</span>
      {many ? <span className="shrink-0"><TeamTag name={n.teamName} /></span> : null}
    </span>
  );
  const line = (n: Named) => <li key={n.id} className="min-w-0">{name(n)}</li>;
  // Each check draws in 40ms after the one before; with reduced motion they are simply there.
  const doneLine = (n: Named, at: number) => (
    <li key={n.id} className="flex min-w-0 items-center gap-2">
      <CheckIcon aria-hidden className="size-4 shrink-0 motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-50 motion-safe:duration-150"
        style={{ color: solidColor("green"), animationDelay: `${at * 40}ms`, animationFillMode: "backwards" }} />
      {name(n)}
    </li>
  );
  const more = closing ? closing.done.length - CLOSING_LIST : 0;

  return (
    <Dialog open={open} onOpenChange={(o) => void start(o)}>
      <DialogTrigger asChild><Button variant="ghost">Shut down</Button></DialogTrigger>
      {/* Capped at the viewport with the review scrolling in the middle, like the New task dialog. */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-2xl">
        <DialogHeader>
          {/* The title is the dialog's name; on the closing step it becomes the day's summary, read out as it changes. */}
          <DialogTitle aria-live="polite">{closing ? shutdownSummary(closing.done.length, closing.moved) : "Shut down"}</DialogTitle>
          {closing ? null : <DialogDescription>What got done today, and what moves to tomorrow's plan. Due dates stay the same.</DialogDescription>}
        </DialogHeader>
        {closing ? (
          <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto overflow-x-hidden px-1 text-sm">
            {closing.done.length ? (
              <section aria-label="Done today">
                <ul className="space-y-1">{closing.done.slice(0, CLOSING_LIST).map(doneLine)}</ul>
                {more > 0 ? <p className="mt-1 pl-6 text-muted-foreground">and {more} more</p> : null}
              </section>
            ) : null}
            {closing.failed.map((team) => <p key={team} role="alert" className="text-destructive">Couldn&apos;t shut down {team}. Open Shut down again to retry.</p>)}
            <DialogDescription>See you tomorrow.</DialogDescription>
          </div>
        ) : review ? (
          <div className="-mx-1 min-h-0 space-y-4 overflow-y-auto overflow-x-hidden px-1 text-sm">
            <section aria-label="Done today"><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Done today</h3>
              {review.done.length ? <ul className="list-disc pl-5">{review.done.map(line)}</ul> : <p className="text-muted-foreground">Nothing done yet today.</p>}
            </section>
            <section aria-label="Not finished"><h3 className="mb-1 text-xs font-semibold text-muted-foreground">Not finished</h3>
              {review.unfinished.length ? <ul className="list-disc pl-5">{review.unfinished.map(line)}</ul> : <p className="text-muted-foreground">Everything is done.</p>}
            </section>
          </div>
        ) : (
          <p role="status" className="py-6 text-center text-sm text-muted-foreground">Loading…</p>
        )}
        {/* On the closing step focus moves to Close as the review's button leaves, so it stays inside the dialog. */}
        <DialogFooter>
          {closing ? (
            <Button key="close" variant="outline" autoFocus onClick={() => void start(false)}>Close</Button>
          ) : (
            <Button key="confirm" disabled={!review} onClick={() => void confirm()}>Move to tomorrow and finish</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
