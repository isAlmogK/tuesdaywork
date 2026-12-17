"use client";

import { LayoutGridIcon } from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { accentColor, labelStyle, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { buttonVariants } from "@/components/ui/button";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import { CASE_STUDY, type CaseRow, type CaseStatus, STATUS_COLORS, type Story, type StoryId } from "./case-study";
import { nextWorkspace } from "./case-study-logic";
import { CAL_DAYS, CAL_MONTH, CAL_WEEKDAYS } from "./demos/calendar-logic";
import { Chip } from "./demos/sales-parts";
import { Container } from "./section";
import { SectionHead } from "./section-head";

const { stories: STORIES } = CASE_STUDY;
const storyOf = (id: StoryId) => STORIES.find((s) => s.id === id)!;

/** Soft priority tints, as the column types' sample cells draw them. */
const PRIORITY: Record<string, string> = { High: "orange", Medium: "blue", Low: "gray" };
/** A group's colour on the pictures' boards: group colours skip the status hues (DESIGN.md). */
const GROUP_COLOR = "teal";
const EVENT_COLOR = "teal";

const pill = "inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-xs font-medium whitespace-nowrap";
const externalLink = "font-medium underline underline-offset-4 outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50 rounded-sm";

/** The label on every picture's invented values. */
function Sample({ text }: { text: string }) {
  return <span className={pill} style={labelStyle("gray")}>{text}</span>;
}

/** A board's name with its icon (the default layout-grid in blue, as in the sidebar). */
function BoardName({ name }: { name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
      <LayoutGridIcon aria-hidden className="size-4 shrink-0" style={{ color: accentColor("blue") }} />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** One part of a picture: its caption, then what it shows. */
function Part({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-[0.8125rem] font-medium text-muted-foreground">{caption}</p>
      {children}
    </div>
  );
}

function StatusCell({ status }: { status: CaseStatus }) {
  return (
    <td className="truncate border border-grid-line px-2 text-center text-[0.8125rem] font-medium" style={solidLabelStyle(STATUS_COLORS[status])}>{status}</td>
  );
}

/** Subitems done of all, as a thin bar and a count. */
function Progress({ value }: { value: readonly [number, number] }) {
  const [done, of] = value;
  return (
    <td className="border border-grid-line px-2">
      <span className="flex items-center gap-2">
        <span className="h-1.5 flex-1 overflow-hidden rounded-sm bg-muted">
          <span className="block h-full rounded-sm" style={{ width: `${(done / of) * 100}%`, background: solidColor("green") }} />
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">{done}/{of}</span>
      </span>
    </td>
  );
}

/**
 * Rows of one board's group, drawn like the board: the coloured group title, a bar down each row's left edge, then
 * the columns these rows have. Extra cells show from a wide enough picture (@md); the item and status always do.
 */
function MiniBoard({ rows, heads = [] }: { rows: readonly CaseRow[]; heads?: readonly string[] }) {
  const first = rows[0]!;
  const hasStatus = rows.some((r) => r.status);
  const hasProgress = rows.some((r) => r.progress);
  const cells = rows.some((r) => r.cells) ? heads : [];
  return (
    <div className="min-w-0">
      <BoardName name={first.board} />
      <p className="mt-1 flex h-8 items-center text-sm font-semibold" style={{ color: accentColor(GROUP_COLOR) }}>{first.group}</p>
      <table className="w-full table-fixed border-collapse text-sm">
        <caption className="sr-only">{`${first.board}, ${first.group}`}</caption>
        <colgroup>
          <col className="w-1" />
          <col />
          {hasProgress ? <col className="w-[5.5rem]" /> : null}
          {cells.map((h) => <col key={h} className={cn("hidden @md:table-column", hasProgress ? "w-[5.5rem]" : "w-[13rem]")} />)}
          {hasStatus ? <col className="w-[6.5rem]" /> : null}
        </colgroup>
        <thead>
          <tr className="h-8 bg-header-bg text-[0.8125rem] text-muted-foreground">
            <td aria-hidden className="bg-background" />
            <th scope="col" className="border border-grid-line px-3 text-left font-normal">Item</th>
            {hasProgress ? <th scope="col" className="border border-grid-line px-2 font-normal">Progress</th> : null}
            {cells.map((h) => <th key={h} scope="col" className="hidden border border-grid-line px-2 font-normal @md:table-cell">{h}</th>)}
            {hasStatus ? <th scope="col" className="border border-grid-line px-2 font-normal">Status</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.item} className="h-10">
              <td aria-hidden style={{ background: solidColor(GROUP_COLOR) }} />
              <th scope="row" className="border border-grid-line px-3 text-left font-normal">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
                  <span className="min-w-0">{r.item}</span>
                  {r.byClaude ? <span className={pill} style={labelStyle("purple")}>{CASE_STUDY.byClaude}</span> : null}
                </span>
              </th>
              {hasProgress ? (r.progress ? <Progress value={r.progress} /> : <td className="border border-grid-line" />) : null}
              {cells.map((h, i) => {
                const v = r.cells?.[i] ?? "";
                return (
                  <td key={h} className="hidden truncate border border-grid-line px-2 @md:table-cell">
                    {PRIORITY[v] ? <span className={pill} style={labelStyle(PRIORITY[v])}>{v}</span> : v}
                  </td>
                );
              })}
              {hasStatus ? (r.status ? <StatusCell status={r.status} /> : <td className="border border-grid-line" />) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The rows of a picture, one MiniBoard per board, in order. */
function Boards({ story, from = 0 }: { story: Story; from?: number }) {
  const { rows, cellHeads, captions } = story.picture;
  const boards = [...new Set(rows.map((r) => r.board))];
  return boards.map((b, i) => (
    <Part key={b} caption={captions[from + i] ?? ""}>
      <MiniBoard rows={rows.filter((r) => r.board === b)} heads={cellHeads} />
    </Part>
  ));
}

/** A form as the public form draws its fields: a label over a bordered field. */
function FormPart({ story }: { story: Story }) {
  const f = story.picture.form!;
  return (
    <Part caption={story.picture.captions[0]!}>
      <div className="rounded-md border p-3">
        <p className="text-sm font-semibold">{f.title}</p>
        <div className="mt-2 grid gap-2 @md:grid-cols-2">
          {f.fields.map((x) => (
            <div key={x.label} className="min-w-0">
              <p className="text-[0.8125rem] text-muted-foreground">{x.label}</p>
              <p className="mt-1 flex h-9 items-center truncate rounded-md border px-2.5 text-sm">{x.value}</p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[0.8125rem] text-muted-foreground">{f.more}. {f.after}</p>
      </div>
    </Part>
  );
}

/** Three mailboxes (addresses not shown), then the reply with its AI label and reason. */
function ReplyParts({ story }: { story: Story }) {
  const r = story.picture.reply!;
  const [mailboxes, read] = story.picture.captions;
  return (
    <>
      <Part caption={mailboxes!}>
        <div aria-hidden className="flex flex-wrap gap-2">
          {Array.from({ length: r.mailboxes }, (_, i) => (
            <span key={i} className="flex h-8 w-20 items-center rounded-sm border px-2"><span className="h-2 w-full rounded-sm bg-muted" /></span>
          ))}
        </div>
      </Part>
      <Part caption={read!}>
        <div className="border-l-2 pl-3 text-sm">
          <p>{r.body}</p>
          <p className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
            <Chip label={r.label} />
            <span className="text-muted-foreground">{r.reason}</span>
          </p>
        </div>
      </Part>
    </>
  );
}

/** The four forms as a list with hairlines (what each asks, what happens next), then a month of Community Events. */
function MarketingParts({ story }: { story: Story }) {
  const { forms, calendar, captions } = story.picture;
  const byDay = new Map(calendar!.events.map((e) => [e.day, e.name]));
  return (
    <>
      <Part caption={captions[0]!}>
        <ul className="grid border-t @md:grid-cols-2 @md:gap-x-4">
          {forms!.map((f) => (
            <li key={f.name} className="min-w-0 border-b py-2">
              <p className="truncate text-sm font-medium">{f.name}</p>
              <p className="truncate text-[0.8125rem] text-muted-foreground">{f.asks}</p>
              <p className="truncate text-[0.8125rem]">{f.then}</p>
            </li>
          ))}
        </ul>
      </Part>
      <Part caption={captions[1]!}>
        <div className="flex items-center justify-between gap-2">
          <BoardName name={calendar!.board} />
          <span className="text-[0.8125rem] text-muted-foreground">{CAL_MONTH}</span>
        </div>
        <ul className="sr-only">{calendar!.events.map((e) => <li key={e.name}>{`${e.name}, December ${e.day}`}</li>)}</ul>
        <div aria-hidden className="mt-2 grid grid-cols-7 border-t border-l text-[0.75rem]">
          {CAL_WEEKDAYS.map((d) => <span key={d} className="border-r border-b bg-header-bg px-1 py-0.5 text-muted-foreground">{d}</span>)}
          {CAL_DAYS.map((d, i) => {
            const event = d.inMonth ? byDay.get(d.day) : undefined;
            return (
              <span key={i} className={cn("h-11 min-w-0 border-r border-b px-1 pt-0.5", !d.inMonth && "text-muted-foreground/60")}>
                <span className="tabular-nums">{d.day}</span>
                {event ? (
                  <span className="mt-0.5 block h-1.5 truncate rounded-sm @md:h-4 @md:px-1 @md:text-[0.6875rem] @md:leading-4 @md:font-medium" style={labelStyle(EVENT_COLOR)}>
                    <span className="hidden @md:inline">{event}</span>
                  </span>
                ) : null}
              </span>
            );
          })}
        </div>
      </Part>
    </>
  );
}

/** Pagetrail's pages read as bars (no times), then the chat alert. */
function DocParts({ story }: { story: Story }) {
  const d = story.picture.doc!;
  const [read, chat] = story.picture.captions;
  return (
    <>
      <Part caption={read!}>
        <div className="rounded-md border p-3">
          <p className="text-sm font-semibold">{d.title}</p>
          <ul className="mt-2 space-y-1.5">
            {d.pages.map((p) => (
              <li key={p.name} className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-3 text-[0.8125rem]">
                <span className="truncate">{p.name}</span>
                <span className="h-2 overflow-hidden rounded-sm bg-muted">
                  <span className="block h-full rounded-sm" style={{ width: `${p.read * 100}%`, background: solidColor("cyan") }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Part>
      <Part caption={chat!}>
        <p className="flex min-h-9 items-center rounded-sm border px-2.5 text-[0.8125rem]">
          <span className="min-w-0 truncate"><span className="font-semibold">{d.alert.from}:</span> {d.alert.text}</span>
        </p>
      </Part>
    </>
  );
}

/**
 * A story working, as one picture: each part captioned, every invented value under the story's sample label. The
 * parts stack; nothing animates.
 */
export function StoryPicture({ id, className }: { id: StoryId; className?: string }) {
  const s = storyOf(id);
  return (
    <div className={cn("@container min-w-0 space-y-5", className)}>
      <Sample text={s.picture.sample} />
      {id === "demo" ? <><FormPart story={s} /><Boards story={s} from={1} /></> : null}
      {id === "replies" ? <><ReplyParts story={s} /><Boards story={s} from={2} /></> : null}
      {id === "marketing" ? <MarketingParts story={s} /> : null}
      {id === "pagetrail" ? <><DocParts story={s} /><Boards story={s} from={2} /></> : null}
      {id === "engineering" ? <Boards story={s} /> : null}
    </div>
  );
}

/** A story's words: the problem, how DogBase set it up, what is no longer done by hand, and Pagetrail's link. */
export function StoryText({ id, size = "pane" }: { id: StoryId; size?: "pane" | "page" }) {
  const s = storyOf(id);
  const page = size === "page";
  const head = page ? "text-lg font-semibold" : "text-[0.8125rem] font-medium text-muted-foreground";
  const body = page ? "text-[1.0625rem] leading-[1.65]" : "text-sm leading-relaxed";
  // On the page the story's title is an h2; in the window it is an h3.
  const H = page ? "h3" : "h4";
  return (
    <div className="min-w-0">
      <p className={cn(page ? "text-pretty text-[length:var(--site-lede)] leading-[1.45]" : "text-[0.9375rem] font-medium")}>{s.problem}</p>
      <H className={cn(head, page ? "mt-8" : "mt-4")}>{CASE_STUDY.setupTitle}</H>
      <ul className={cn(body, "mt-2 list-disc space-y-1.5 pl-5")}>{s.setup.map((x) => <li key={x}>{x}</li>)}</ul>
      <H className={cn(head, page ? "mt-8" : "mt-4")}>{CASE_STUDY.byHandTitle}</H>
      <ul className={cn(body, "mt-2 list-disc space-y-1 pl-5 text-muted-foreground")}>{s.byHand.map((x) => <li key={x}>{x}</li>)}</ul>
      {s.link ? (
        <p className={cn(body, "mt-4")}><a href={s.link.href} {...newTab(s.link.href)} className={externalLink}>{s.link.label}</a></p>
      ) : null}
    </div>
  );
}

/** One story in the window: its title and workspace, then the words beside the picture (stacked in a narrow pane). */
function StoryPane({ id }: { id: StoryId }) {
  const s = storyOf(id);
  return (
    <div className="@container min-w-0">
      <div className="flex min-h-12 flex-wrap items-center gap-x-2 border-b px-4 py-2">
        <h3 className="text-base font-semibold">{s.title}</h3>
        <span className="text-sm text-muted-foreground">{s.workspace}</span>
      </div>
      <div className="grid gap-8 px-4 py-5 @3xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <StoryText id={id} />
        <StoryPicture id={id} />
      </div>
    </div>
  );
}

const tabId = (id: StoryId) => `case-tab-${id}`;
const panelId = (id: StoryId) => `case-panel-${id}`;

/**
 * The stories as a list in the sidebar's style beside the chosen one. The list is tabs (arrows, Home and End; a tap or
 * click). Every pane is in the page, the others hidden: from md they share one grid cell, so the window keeps the
 * tallest one's height and nothing below moves; below md the window takes the chosen one's height. Without JavaScript
 * the first story is what shows. Nothing moves, so reduced motion changes nothing.
 */
function Window() {
  const [chosen, setChosen] = useState(() => STORIES.findIndex((s) => s.id === CASE_STUDY.initial));
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent) {
    const next = nextWorkspace(chosen, e.key, STORIES.length);
    if (next === null) return;
    e.preventDefault();
    setChosen(next);
    tabs.current[next]?.focus();
  }

  return (
    <div className="mt-10 overflow-hidden rounded-lg border bg-background md:mt-12 md:grid md:grid-cols-[16rem_minmax(0,1fr)]">
      <div className="border-b bg-sidebar p-2 md:border-r md:border-b-0">
        <p className="flex h-11 items-center px-2 text-base font-semibold">{CASE_STUDY.team}</p>
        <p className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{CASE_STUDY.section.stories}</p>
        <div role="tablist" aria-label={CASE_STUDY.section.pick} aria-orientation="vertical" onKeyDown={onKeyDown}>
          {STORIES.map((s, i) => {
            const on = i === chosen;
            return (
              <button
                key={s.id}
                ref={(el) => { tabs.current[i] = el; }}
                id={tabId(s.id)}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={panelId(s.id)}
                tabIndex={on ? 0 : -1}
                onClick={() => setChosen(i)}
                className={cn(
                  "flex min-h-11 w-full flex-col justify-center rounded-md px-2 py-1.5 text-left outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  on ? "bg-sidebar-active text-foreground" : "text-sidebar-foreground hover:bg-sidebar-active",
                )}
              >
                <span className={cn("text-sm leading-snug", on && "font-medium")}>{s.title}</span>
                <span className="text-xs text-muted-foreground">{s.workspace}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid min-w-0">
        {STORIES.map((s, i) => {
          const on = i === chosen;
          return (
            <div
              key={s.id}
              id={panelId(s.id)}
              role="tabpanel"
              aria-labelledby={tabId(s.id)}
              aria-hidden={on ? undefined : true}
              inert={!on}
              className={cn("col-start-1 row-start-1 min-w-0", !on && "invisible max-md:hidden")}
            >
              <StoryPane id={s.id} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * "We run DogBase on Tuesday" on the landing page, after the product has been shown (What's in the box and Columns):
 * the head, the window of five stories, then the one line that keeps the scale and the link to the full page.
 */
export function CaseStudy() {
  const s = CASE_STUDY.section;
  return (
    <section id="case-study" aria-labelledby="case-study-title" className="border-t py-24 md:py-32">
      <Container>
        <SectionHead id="case-study-title" color="violet" label={s.label} title={s.title} intro={s.intro} />
        <Window />
        <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted-foreground">{s.scale}</p>
          <Link href={CASE_STUDY.path} className={cn(buttonVariants({ variant: "outline" }), "h-11 shrink-0 self-start px-4 text-[0.9375rem] sm:self-auto")}>{s.link}</Link>
        </div>
      </Container>
    </section>
  );
}
