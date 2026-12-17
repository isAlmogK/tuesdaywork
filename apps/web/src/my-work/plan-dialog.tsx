"use client";

import { FOCUS_CAP } from "@tuesday/core/my-work-merge";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { TeamTag } from "@/components/team-tag";
import { uiCallAs } from "@/server/ui-call";
import { meetingLine } from "./calendar-events";
import { filterWork } from "./team-filter";
import type { MyWorkApi } from "./use-my-work";

/** Higher score first, then name: the same order as Focus across teams. */
const byScore = (byId: MyWorkApi["byId"]) => (a: string, b: string) => {
  const x = byId.get(a)!;
  const y = byId.get(b)!;
  return y.score - x.score || x.name.localeCompare(y.name);
};

/** One proposal from every team: one team keeps its own order; several merge like Focus, capped at FOCUS_CAP. */
function mergeProposals(byId: MyWorkApi["byId"], plans: { itemIds: string[]; reasons: Record<string, string> }[]) {
  // Only items on screen, so the first/last row and the picked count match what the list shows.
  const ids = plans.flatMap((p) => p.itemIds).filter((id) => byId.has(id));
  const proposed = plans.length > 1 ? [...ids].sort(byScore(byId)).slice(0, FOCUS_CAP) : ids;
  return { proposed, reasons: Object.assign({}, ...plans.map((p) => p.reasons)) as Record<string, string> };
}

export function PlanDialog({ api, teamFilter, autoOpen = false, onClosed }: {
  api: MyWorkApi; teamFilter: string;
  /** Opens on mount (or when it turns true) as a click on Plan my day does: My Work's ?do=plan. */
  autoOpen?: boolean;
  /** Called whenever the dialog closes. */
  onClosed?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<string[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [many, setMany] = useState(false);
  const [meetings, setMeetings] = useState(0);

  function close() {
    setOpen(false);
    onClosed?.();
  }
  async function start(next: boolean) {
    if (!next) return close();
    setOpen(true);
    setLoaded(false);
    setOrder([]);
    setPicked(new Set());
    setReasons({});
    setMeetings(0);
    const shown = filterWork(api.work, teamFilter);
    if (shown.parts.length === 0) {
      toast.error("Couldn't load your teams. Try again.");
      return close();
    }
    const results = await Promise.all(shown.parts.map(async (p) => ({ team: p.team, res: await uiCallAs(p.team.id, "myWork.planDay", {}) })));
    for (const { team, res } of results) if (!res.ok) toast.error(`Couldn't plan for ${team.name}.`);
    const plans = results.flatMap((r) => (r.res.ok ? [r.res.data] : []));
    if (plans.length === 0) return close();
    const { proposed, reasons: merged } = mergeProposals(api.byId, plans);
    // On-hold items aren't candidates for the day.
    const held = new Set(shown.onHold);
    const rest = shown.items.map((i) => i.id).filter((id) => !proposed.includes(id) && !held.has(id));
    setOrder([...proposed, ...rest]);
    setPicked(new Set(proposed));
    setReasons(merged);
    setMany(shown.parts.length > 1);
    // The calendar is the person's, so every team counts the same meetings.
    setMeetings(Math.max(0, ...plans.map((p) => p.meetingMinutes)));
    setLoaded(true);
  }

  // A link (?do=plan) opens it once per request, not again on a re-render or after it closes.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoOpen) { autoStarted.current = false; return; }
    if (autoStarted.current) return;
    autoStarted.current = true;
    void start(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new request reruns it; start reads the current work
  }, [autoOpen]);
  const move = (id: string, dir: -1 | 1) => setOrder((o) => {
    const i = o.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= o.length) return o;
    const next = [...o];
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next;
  });

  return (
    <Dialog open={open} onOpenChange={(o) => void start(o)}>
      <DialogTrigger asChild><Button variant="ghost">Plan my day</Button></DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Plan my day</DialogTitle>
          <DialogDescription>Check what you'll work on today and put it in order.</DialogDescription>
        </DialogHeader>
        {!loaded ? (
          <p role="status" className="py-6 text-center text-sm text-muted-foreground">Planning your day…</p>
        ) : order.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Nothing is assigned to you yet.</p>
        ) : null}
        {loaded && meetingLine(meetings) ? <p className="text-sm text-muted-foreground">{meetingLine(meetings)}</p> : null}
        <ul className="max-h-96 space-y-1 overflow-y-auto empty:hidden">
          {order.map((id, at) => {
            const item = api.byId.get(id);
            if (!item) return null;
            return (
              <li key={id} className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                <Checkbox aria-label={item.name} checked={picked.has(id)} onCheckedChange={(c) => setPicked((p) => { const n = new Set(p); if (c) n.add(id); else n.delete(id); return n; })} />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-sm">{item.name}</span>
                    {many ? <TeamTag name={item.teamName} /> : null}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{reasons[id] ?? item.boardName}</div>
                </div>
                <Button size="icon-xs" variant="ghost" aria-label={`Move ${item.name} up`} disabled={at === 0} onClick={() => move(id, -1)}><ArrowUpIcon /></Button>
                <Button size="icon-xs" variant="ghost" aria-label={`Move ${item.name} down`} disabled={at === order.length - 1} onClick={() => move(id, 1)}><ArrowDownIcon /></Button>
              </li>
            );
          })}
        </ul>
        <DialogFooter>
          <Button disabled={!loaded || picked.size === 0} onClick={async () => { if (await api.acceptPlan(order.filter((id) => picked.has(id)))) close(); }}>
            Accept plan ({picked.size})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
