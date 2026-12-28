"use client";

import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Image from "next/image";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { accentColor, labelStyle, solidColor } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { type Focus, focusTransform, nextFeature, nextGroup, type Step, stepGroup, stepTowards } from "./box-features-logic";
import { type BoxGroup, type BoxItem, type BoxItemId, SECTIONS } from "./content";
import { CalendarDemo } from "./demos/calendar-demo";
import { Container } from "./section";
import { SectionHead } from "./section-head";
import { type ShotName, SHOTS } from "./shot";
import focusData from "./shot-focus.json";

/** The stage's height / width (5:4), fixed so switching items never moves the page. */
const STAGE_RATIO = 0.8;
const FADE_MS = 200;
/** How long a group takes to slide in (and the last one out). */
const SLIDE_MS = 250;
// The stage is at most ~650px wide on desktop and zooms up to 1.6×; on phones it is the column's width.
const STAGE_SIZES = "(min-width: 1024px) 1040px, 160vw";

/** Each item's screen (scripts/capture-screens.mjs) and, where the stage zooms, the measured part to zoom toward. */
const SCREENS: Record<Exclude<BoxItemId, "calendar">, { shot: Exclude<ShotName, "board" | "phoneBoard">; focus?: string }> = {
  boards: { shot: "table" },
  kanban: { shot: "kanban" },
  subitems: { shot: "subitems", focus: "rows" },
  formulas: { shot: "formulas", focus: "columns" },
  "item-panel": { shot: "item", focus: "panel" },
  "my-work": { shot: "my-work" },
  inbox: { shot: "inbox", focus: "list" },
  "email-notifications": { shot: "email-notifications", focus: "prefs" },
  workspace: { shot: "workspace" },
  automations: { shot: "automations", focus: "rules" },
  rules: { shot: "rule-builder", focus: "rule" },
  runs: { shot: "run-history", focus: "runs" },
  replies: { shot: "replies", focus: "list" },
  "email-on-items": { shot: "reply-thread", focus: "thread" },
  "lead-rules": { shot: "lead-rule", focus: "rule" },
  "reply-summary": { shot: "reply-summary", focus: "list" },
  "mailbox-boards": { shot: "mailbox-boards", focus: "mailbox" },
  "form-builder": { shot: "form-builder" },
  "public-forms": { shot: "form" },
  docs: { shot: "docs" },
  files: { shot: "files", focus: "tab" },
  "file-viewer": { shot: "file-viewer" },
  "connect-ai": { shot: "connect", focus: "guide" },
  import: { shot: "import" },
  activity: { shot: "activity", focus: "log" },
};
const FOCUS = focusData as Record<string, Record<string, Focus>>;

/** A media query's match; false on the server, so the first paint is the phone markup (CSS lays out both). */
function useMedia(query: string) {
  const subscribe = useCallback((onChange: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/**
 * "What's in the box": one group of features at a time, like one of a board's groups (a 4px bar in its colour). A
 * switcher on top holds the seven group names as underlined tabs (left and right arrows, Home and End) and previous and
 * next arrows that wrap; switching slides the new group in a full width from the side it comes from (250ms, transform
 * only, so text never fades; instant with reduced motion) and selects its first feature. Every group sits in the same
 * grid cell, the others invisible from lg up, so the area keeps the tallest group's height and nothing below moves.
 * Below lg, where a group's screens open in its list and Plan is three times as tall as Collect, the area takes the new group's
 * height at the tap: the leaving group is laid over it, clipped, while it slides out.
 * Inside a group, from lg up the items are vertical tabs beside a fixed 5:4 stage that crossfades to the chosen item's
 * screen; below lg each item is an accordion that opens its screen under it. Calendar shows the coded calendar demo,
 * as it is Coming at launch.
 */
export function BoxFeatures() {
  const { box } = SECTIONS;
  const groups = box.groups;
  const desktop = useMedia("(min-width: 1024px)");
  const reduce = useMedia("(prefers-reduced-motion: reduce)");
  const [group, setGroup] = useState(0);
  // Phones can close every item (-1); the tab list always has one selected.
  const [active, setActive] = useState(0);
  // The group sliding out while the new one slides in, and which way they go.
  const [slide, setSlide] = useState<{ from: number; active: number; step: Step } | null>(null);
  const groupTabs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabList = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!slide) return;
    const t = window.setTimeout(() => setSlide(null), SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [slide]);

  function show(next: number, step: Step, focus = false) {
    if (next === group) return;
    setSlide(reduce ? null : { from: group, active, step });
    setGroup(next);
    setActive(0);
    const tab = groupTabs.current[next];
    if (focus) tab?.focus({ preventScroll: true });
    // On phones the tabs scroll sideways: bring the chosen one into view without moving the page.
    const list = tabList.current;
    if (tab && list && list.scrollWidth > list.clientWidth) {
      list.scrollTo({ left: tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2, behavior: reduce ? "auto" : "smooth" });
    }
  }

  function onGroupKey(e: KeyboardEvent) {
    const next = nextGroup(group, e.key, groups.length);
    if (next === null) return;
    e.preventDefault();
    show(next.index, next.step, true);
  }

  const arrow = "inline-flex size-11 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-100 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
  return (
    <section id="product" aria-labelledby="box-title" className="overflow-x-clip border-t pt-24 pb-10 md:pt-32 md:pb-14">
      <Container>
        <SectionHead id="box-title" color="blue" label={box.label} title={box.title} />
        <div className="mt-10 flex items-end gap-2 border-b">
          <div
            ref={tabList}
            role="tablist"
            aria-label={box.switcher.label}
            onKeyDown={onGroupKey}
            className="relative -mb-px flex min-w-0 flex-1 snap-x snap-mandatory gap-5 overflow-x-auto [scrollbar-width:none] sm:gap-7 md:gap-3 lg:gap-7 [&::-webkit-scrollbar]:hidden"
          >
            {groups.map((g, gi) => {
              const on = gi === group;
              return (
                <button
                  key={g.name}
                  ref={(el) => { groupTabs.current[gi] = el; }}
                  id={groupTabId(g)}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  aria-controls={groupPanelId(g)}
                  tabIndex={on ? 0 : -1}
                  onClick={() => show(gi, stepTowards(group, gi))}
                  className={cn(
                    "h-11 shrink-0 snap-start rounded-t-sm border-b-2 border-transparent px-1 text-base font-semibold whitespace-nowrap outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    !on && "text-muted-foreground hover:text-foreground",
                  )}
                  style={on ? { color: accentColor(g.color), borderColor: solidColor(g.color) } : undefined}
                >
                  {g.name}
                </button>
              );
            })}
          </div>
          <div className="flex shrink-0 items-center gap-1 pb-px">
            <button type="button" aria-label={box.switcher.previous} onClick={() => show(stepGroup(group, -1, groups.length), -1)} className={arrow}>
              <ChevronLeftIcon aria-hidden className="size-4" />
            </button>
            <button type="button" aria-label={box.switcher.next} onClick={() => show(stepGroup(group, 1, groups.length), 1)} className={arrow}>
              <ChevronRightIcon aria-hidden className="size-4" />
            </button>
          </div>
        </div>
        <div className={cn("relative mt-8 grid", slide && "overflow-clip")}>
          {groups.map((g, gi) => {
            const mode = gi === group ? "active" : slide?.from === gi ? "leaving" : "ghost";
            return (
              <GroupPanel
                key={g.name}
                group={g}
                mode={mode}
                step={slide?.step ?? null}
                desktop={desktop}
                reduce={reduce}
                active={mode === "active" ? active : mode === "leaving" ? slide!.active : -1}
                setActive={setActive}
                atLaunch={box.atLaunch}
              />
            );
          })}
        </div>
      </Container>
    </section>
  );
}

/** "Docs and files" → "docs-and-files": safe in an id. */
const slug = (g: BoxGroup) => g.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const groupTabId = (g: BoxGroup) => `box-group-tab-${slug(g)}`;
const groupPanelId = (g: BoxGroup) => `box-group-${slug(g)}`;

/**
 * One group's features and stage. "active" is the shown group (sliding in when `step` is set), "leaving" slides out,
 * and a "ghost" is invisible and inert from lg up, there only to hold the area's height, and not rendered below lg.
 */
function GroupPanel({ group, mode, step, desktop, reduce, active, setActive, atLaunch }: {
  group: BoxGroup; mode: "active" | "leaving" | "ghost"; step: Step | null; desktop: boolean; reduce: boolean;
  active: number; setActive: (i: number) => void; atLaunch: string;
}) {
  const items = group.items;
  const selected = Math.max(0, active);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const live = mode === "active";
  const stageId = `box-stage-${slug(group)}`;

  function onKeyDown(e: KeyboardEvent) {
    if (!desktop || !live) return;
    const next = nextFeature(selected, e.key, items.length);
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return (
    <div
      id={groupPanelId(group)}
      role="tabpanel"
      aria-labelledby={groupTabId(group)}
      aria-hidden={live ? undefined : true}
      inert={!live}
      className={cn(
        "col-start-1 row-start-1 grid min-w-0 gap-10 lg:grid-cols-12",
        mode === "ghost" && "invisible max-lg:hidden",
        // A full-width slide, transform only: page text moves, it never fades.
        mode === "leaving" && "pointer-events-none animate-out fill-mode-forwards duration-250 ease-in-out max-lg:absolute max-lg:inset-x-0 max-lg:top-0",
        mode === "leaving" && (step === -1 ? "slide-out-to-right" : "slide-out-to-left"),
        live && step !== null && "animate-in duration-250 ease-in-out",
        live && step !== null && (step === -1 ? "slide-in-from-left" : "slide-in-from-right"),
      )}
    >
      <div className="relative self-start pl-4 lg:col-span-5">
        <span aria-hidden className="absolute inset-y-0 left-0 w-1 rounded-sm" style={{ background: solidColor(group.color) }} />
        <div
          role={desktop ? "tablist" : undefined}
          aria-orientation={desktop ? "vertical" : undefined}
          aria-labelledby={groupTabId(group)}
          onKeyDown={onKeyDown}
          className="divide-y lg:divide-y-0"
        >
          {items.map((item, i) => {
            const on = desktop ? mode !== "ghost" && i === selected : i === active;
            return (
              <div key={item.id} role={desktop ? "presentation" : undefined}>
                <button
                  ref={(el) => { tabs.current[i] = el; }}
                  id={`box-tab-${item.id}`}
                  type="button"
                  role={desktop ? "tab" : undefined}
                  aria-selected={desktop ? on : undefined}
                  aria-controls={desktop ? stageId : on ? `box-region-${item.id}` : undefined}
                  aria-expanded={desktop ? undefined : on}
                  tabIndex={desktop ? (on ? 0 : -1) : undefined}
                  onClick={() => setActive(!desktop && on ? -1 : i)}
                  className={cn(
                    "flex min-h-11 w-full items-start gap-3 rounded-sm py-2.5 text-left outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring lg:px-3",
                    desktop && (on ? "bg-row-selected" : "hover:bg-muted"),
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={cn("text-base font-medium", desktop && !on && "text-muted-foreground")}>{item.term}</span>
                      {item.atLaunch ? (
                        <span className="rounded-sm px-1.5 py-0.5 text-[0.75rem] font-medium" style={labelStyle("teal")}>{atLaunch}</span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block text-sm leading-snug text-muted-foreground">{item.text}</span>
                  </span>
                  <ChevronDownIcon aria-hidden className={cn("mt-1 size-4 shrink-0 text-muted-foreground transition-transform duration-150 lg:hidden", on && "rotate-180")} />
                </button>
                {!desktop && on ? (
                  <div id={`box-region-${item.id}`} role="region" aria-labelledby={`box-tab-${item.id}`} className="pt-1 pb-5 lg:hidden">
                    {item.id === "calendar" ? <CalendarDemo /> : <StageFrame><Layer item={item} /></StageFrame>}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      {mode !== "ghost" ? (
        <div className="hidden lg:col-span-7 lg:block">
          <div
            id={stageId}
            role="tabpanel"
            aria-labelledby={`box-tab-${items[selected]!.id}`}
            tabIndex={live ? 0 : -1}
            className="sticky top-24 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {desktop ? <CrossfadeStage item={items[selected]!} reduce={reduce} /> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** A newly chosen item fades in over the last one (opacity only, 200ms); with reduced motion it simply replaces it. */
function CrossfadeStage({ item, reduce }: { item: BoxItem; reduce: boolean }) {
  const [layers, setLayers] = useState<{ current: BoxItem; previous: BoxItem | null }>({ current: item, previous: null });
  if (layers.current !== item) setLayers({ current: item, previous: reduce ? null : layers.current });
  useEffect(() => {
    if (!layers.previous) return;
    const t = window.setTimeout(() => setLayers((l) => ({ ...l, previous: null })), FADE_MS);
    return () => window.clearTimeout(t);
  }, [layers.previous]);

  const entering = layers.previous !== null;
  if (layers.current.id === "calendar") {
    // The demo draws its own frame, with Replay under it, inside the same 5:4 box.
    return (
      <div className="relative aspect-[5/4]">
        {layers.previous ? <StageFrame className="absolute inset-0"><Layer item={layers.previous} /></StageFrame> : null}
        <div key="calendar" className={cn("absolute inset-0 bg-background", entering && "animate-in fade-in duration-200")}>
          <CalendarDemo height="calc(100% - 3.25rem)" className="h-full" />
        </div>
      </div>
    );
  }
  return (
    <StageFrame>
      {layers.previous && layers.previous.id !== "calendar" ? <Layer item={layers.previous} /> : null}
      <Layer key={layers.current.id} item={layers.current} entering={entering} />
    </StageFrame>
  );
}

function StageFrame({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("relative aspect-[5/4] overflow-hidden rounded-lg border bg-background", className)}>{children}</div>;
}

/** One item's screenshot, zoomed toward its focus when it has one (the image never shows past its edges). */
function Layer({ item, entering = false }: { item: BoxItem; entering?: boolean }) {
  if (item.id === "calendar") return null;
  const screen = SCREENS[item.id];
  const shot = SHOTS[screen.shot];
  const focus = screen.focus ? FOCUS[screen.shot]?.[screen.focus] ?? null : null;
  const t = focusTransform(focus, shot.height / shot.width, STAGE_RATIO);
  return (
    <div className={cn("absolute inset-0 bg-background", entering && "animate-in fade-in duration-200")}>
      <div className="absolute top-0 left-0 w-full origin-top-left" style={{ transform: `translate(${t.x}%, ${t.y}%) scale(${t.scale})` }}>
        <Image src={shot.src} width={shot.width} height={shot.height} alt={item.alt ?? ""} sizes={STAGE_SIZES} className="block h-auto w-full" />
      </div>
    </div>
  );
}
