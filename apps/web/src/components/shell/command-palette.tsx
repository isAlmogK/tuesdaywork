"use client";

import { ChevronDownIcon, CircleDotIcon, FileTextIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { AppearanceSquare } from "@/components/appearance/appearance-square";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { SidebarWorkspace } from "@/lib/types";
import { uiCall } from "@/server/ui-call";
import { availableCommands, type PaletteCommand } from "./palette-commands";
import {
  browserStorage, flattenTree, freshRecent, loadRecent, OPEN_PALETTE, opensPalette, rank, rememberRecent, type PaletteEntry,
} from "./palette-data";

const PLACEHOLDER = "Search boards, items and docs, or run a command";
/** Item search waits this long after the last key, and starts at this many characters. */
const DEBOUNCE_MS = 150;
const MIN_ITEM_QUERY = 2;
const ITEM_LIMIT = 20;
/** Items shown before "Show N more". */
const ITEMS_SHOWN = 8;

type ItemSearch = { query: string; items: PaletteEntry[] } | { query: string; failed: true };

/**
 * ⌘K (or Ctrl+K) anywhere, / outside text fields, menus and dialogs, or the OPEN_PALETTE event: one field that finds
 * boards, docs, folders, workspaces and items and runs commands. Mounted once, in the app shell.
 */
export function CommandPalette({ workspaces, teamId }: { workspaces: SidebarWorkspace[]; teamId: string }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  /** Counts openings. Each one mounts a new dialog: one that is still fading out would reopen without taking focus. */
  const [opening, setOpening] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [recent, setRecent] = useState<PaletteEntry[]>([]);
  const [commands, setCommands] = useState<PaletteCommand[]>([]);
  const [search, setSearch] = useState<ItemSearch | null>(null);
  /** The query whose items are all shown ("Show N more" was chosen). */
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  /** A command waits until the palette has closed and focus is back where it was (Show keyboard shortcuts needs that). */
  const pending = useRef<(() => void) | null>(null);
  /** Whether the pointer press that led to this select held ⌘ or Ctrl: open in a new tab. */
  const newTabPress = useRef(false);

  const tree = useMemo(() => flattenTree(workspaces), [workspaces]);
  const q = query.trim();

  // Opening starts clean, with the recent list and the commands this page has.
  const openRef = useRef(open);
  openRef.current = open;
  function show() {
    if (openRef.current) return;
    // Mounting a new dialog ends the fading one, whose onCloseAutoFocus must not run a command over this one.
    pending.current = null;
    setOpening((n) => n + 1);
    setQuery("");
    setSelected("");
    setSearch(null);
    setExpandedFor(null);
    setRecent(freshRecent(loadRecent(browserStorage(), teamId), tree));
    setCommands(availableCommands());
    setOpen(true);
  }
  const showRef = useRef(show);
  showRef.current = show;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const action = opensPalette(e);
      if (!action) return;
      e.preventDefault();
      if (action === "toggle" && openRef.current) {
        pending.current = null;
        setOpen(false);
      } else showRef.current();
    }
    const onOpen = () => showRef.current();
    // In the capture phase: fields such as the board's add row stop their keys from bubbling (so the grid's arrows and
    // Enter stay out of them), which would otherwise keep ⌘K from ever reaching the window.
    window.addEventListener("keydown", onKey, true);
    window.addEventListener(OPEN_PALETTE, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener(OPEN_PALETTE, onOpen);
    };
  }, []);

  // Items: 150ms after the last key, from two characters. Only the newest query's answer lands; closing drops it.
  useEffect(() => {
    if (!open || q.length < MIN_ITEM_QUERY) return;
    let live = true;
    const timer = setTimeout(async () => {
      let next: ItemSearch;
      try {
        const res = await uiCall("items.search", { query: q.slice(0, 200), limit: ITEM_LIMIT, order: "recent" });
        next = res.ok
          ? {
            query: q,
            items: res.data.items.map((item) => ({
              kind: "item" as const, id: item.id, title: item.name, href: `/boards/${item.boardId}?item=${item.id}`,
              hint: item.boardName, status: item.status,
            })),
          }
          : { query: q, failed: true };
      } catch {
        next = { query: q, failed: true };
      }
      if (live) setSearch(next);
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [open, q]);

  function close(then?: () => void) {
    pending.current = then ?? null;
    setOpen(false);
  }

  function go(entry: PaletteEntry, newTab: boolean) {
    rememberRecent(browserStorage(), teamId, entry);
    if (newTab) {
      window.open(entry.href, "_blank", "noopener,noreferrer");
      return;
    }
    router.push(entry.href);
    close();
  }

  function runCommand(command: PaletteCommand) {
    close(() => command.run({
      push: (href) => router.push(href),
      toggleTheme: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
    }));
  }

  // What each row's value does, for ⌘Enter, which cmdk doesn't handle.
  const actions = new Map<string, (newTab: boolean) => void>();

  function entryRow(entry: PaletteEntry, key = `${entry.kind}:${entry.id}`) {
    const run = (newTab: boolean) => go(entry, newTab);
    actions.set(key, run);
    return (
      <PaletteRow key={key} value={key} onRun={run} newTabPress={newTabPress} icon={<EntryIcon entry={entry} />}>
        <span className="min-w-0 truncate">{entry.title}</span>
        <span className="min-w-12 flex-1 basis-0 truncate text-xs text-muted-foreground">{entry.hint}</span>
        {entry.status ? (
          <span className="inline-flex h-5 max-w-32 shrink-0 items-center rounded-sm px-1.5 text-xs font-medium" style={solidLabelStyle(entry.status.color)}>
            <span className="truncate">{entry.status.name}</span>
          </span>
        ) : null}
      </PaletteRow>
    );
  }

  function commandRow(command: PaletteCommand) {
    const key = `command:${command.id}`;
    const run = () => runCommand(command);
    actions.set(key, run);
    const Icon = command.icon;
    return (
      <PaletteRow key={key} value={key} onRun={run} newTabPress={newTabPress} icon={<Icon className="text-muted-foreground" />}>
        <span className="min-w-0 truncate">{command.title}</span>
      </PaletteRow>
    );
  }

  // With a query: the tree's matches at once, items when their search answers, then the matching commands.
  const boards = q ? rank(tree.filter((x) => x.kind === "board"), q) : [];
  const docs = q ? rank(tree.filter((x) => x.kind === "doc"), q) : [];
  const places = q ? rank(tree.filter((x) => x.kind === "workspace" || x.kind === "folder"), q) : [];
  const searchesItems = q.length >= MIN_ITEM_QUERY;
  const answer = search && search.query === q ? search : null;
  const items = answer && "items" in answer ? answer.items : [];
  const matchedCommands = q ? rank(commands, q, commands.length, (c) => c.keywords) : commands;
  const nothing = q !== "" && boards.length + docs.length + places.length + matchedCommands.length === 0 &&
    (!searchesItems || (answer !== null && items.length === 0 && !("failed" in answer)));
  const shownCommands = nothing ? commands : matchedCommands;

  // Eight items, then "Show N more". That row takes the ninth item's key, so choosing it turns the same row into
  // the ninth item: the highlight stays put instead of jumping back to the top.
  let itemRows: ReactNode[] = [];
  if (answer && "failed" in answer) itemRows = [<StatusLine key="failed">Couldn&apos;t search items.</StatusLine>];
  else if (searchesItems && !answer) itemRows = [<StatusLine key="searching">Searching…</StatusLine>];
  else if (items.length > ITEMS_SHOWN && expandedFor !== q) {
    const ninth = `item:${items[ITEMS_SHOWN]!.id}`;
    itemRows = items.slice(0, ITEMS_SHOWN).map((x) => entryRow(x));
    actions.set(ninth, () => setExpandedFor(q));
    itemRows.push(
      <PaletteRow key={ninth} value={ninth} onRun={() => setExpandedFor(q)} newTabPress={newTabPress} icon={<ChevronDownIcon className="text-muted-foreground" />}>
        <span className="text-muted-foreground">Show {items.length - ITEMS_SHOWN} more</span>
      </PaletteRow>,
    );
  } else itemRows = items.map((x) => entryRow(x));

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? show() : close())}>
      <DialogContent
        key={opening}
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-16 translate-y-0 gap-0 overflow-hidden rounded-lg p-0 sm:top-24 sm:max-w-[40rem]"
        onCloseAutoFocus={() => {
          // Radix moves focus back right after this handler; the command runs once it has.
          const run = pending.current;
          pending.current = null;
          if (run) setTimeout(run, 0);
        }}
      >
        <DialogTitle className="sr-only">Search and commands</DialogTitle>
        <Command
          shouldFilter={false}
          loop
          vimBindings={false}
          label={PLACEHOLDER}
          value={selected}
          onValueChange={setSelected}
          className="rounded-lg!"
          onKeyDown={(e) => {
            newTabPress.current = false;
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              actions.get(selected)?.(true);
            }
          }}
        >
          <CommandInput placeholder={PLACEHOLDER} value={query} onValueChange={setQuery} />
          {/* Outside the list, so it isn't read as an option; the Commands group under it then lists every command. */}
          {nothing ? <p role="status" className="truncate px-3 pt-3 pb-1 text-sm text-muted-foreground">Nothing matches “{q}”.</p> : null}
          <CommandList className="max-h-[min(28rem,calc(100dvh-10rem))] pb-1">
            {q === "" ? (
              <>
                {recent.length ? <PaletteGroup heading="Recent" color="gray">{recent.map((x) => entryRow(x))}</PaletteGroup> : null}
                <PaletteGroup heading="Commands" color="gray">{commands.map(commandRow)}</PaletteGroup>
              </>
            ) : (
              <>
                {boards.length ? <PaletteGroup heading="Boards" color="blue">{boards.map((x) => entryRow(x))}</PaletteGroup> : null}
                {docs.length ? <PaletteGroup heading="Docs" color="indigo">{docs.map((x) => entryRow(x))}</PaletteGroup> : null}
                {places.length ? <PaletteGroup heading="Workspaces and folders" color="teal">{places.map((x) => entryRow(x))}</PaletteGroup> : null}
                {itemRows.length ? <PaletteGroup heading="Items" color="purple">{itemRows}</PaletteGroup> : null}
                {shownCommands.length ? <PaletteGroup heading="Commands" color="gray">{shownCommands.map(commandRow)}</PaletteGroup> : null}
              </>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

/** A result group, headed like a board group: a 4 × 16px bar in the group's colour, then the muted title. */
function PaletteGroup({ heading, color, children }: { heading: string; color: string; children: ReactNode }) {
  return (
    <CommandGroup
      heading={
        <span className="flex items-center gap-2">
          <span aria-hidden className="h-4 w-1 shrink-0" style={{ backgroundColor: solidColor(color) }} />
          {heading}
        </span>
      }
    >
      {children}
    </CommandGroup>
  );
}

/** One row. Enter or a click runs it; ⌘Enter (handled by the palette) or a ⌘-click runs it in a new tab. */
function PaletteRow({ value, icon, onRun, newTabPress, children }: {
  value: string; icon: ReactNode; onRun(newTab: boolean): void; newTabPress: { current: boolean }; children: ReactNode;
}) {
  return (
    <CommandItem
      value={value}
      onMouseDown={(e) => { newTabPress.current = e.metaKey || e.ctrlKey; }}
      onSelect={() => {
        const newTab = newTabPress.current;
        newTabPress.current = false;
        onRun(newTab);
      }}
      // The base item's trailing check mark isn't used here; rows keep the 4px radius.
      className="h-9 gap-2 py-0 pointer-coarse:h-11 in-data-[slot=dialog-content]:rounded-sm! [&>svg:last-child]:hidden"
    >
      {icon}
      {children}
    </CommandItem>
  );
}

function StatusLine({ children }: { children: ReactNode }) {
  return <div className="flex h-9 items-center px-2 text-sm text-muted-foreground">{children}</div>;
}

/** The board's, folder's or workspace's own icon in its colour; a doc or an item gets a plain one. */
function EntryIcon({ entry }: { entry: PaletteEntry }) {
  if (entry.icon && entry.color) return <AppearanceSquare icon={entry.icon} color={entry.color} />;
  const Icon = entry.kind === "doc" ? FileTextIcon : CircleDotIcon;
  return <span className="flex size-5 shrink-0 items-center justify-center"><Icon aria-hidden className="text-muted-foreground" /></span>;
}
