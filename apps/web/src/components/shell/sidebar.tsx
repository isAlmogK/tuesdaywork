"use client";

import { DragDropProvider, PointerSensor, type DragMoveEvent } from "@dnd-kit/react";
import { HomeIcon, InboxIcon, MenuIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, PlusIcon, SearchIcon, SettingsIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import { pageInWorkspace } from "@/components/delete-workspace";
import { InlineInput } from "@/components/inline-edit";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SidebarWorkspace } from "@/lib/types";
import { cn } from "@/lib/utils";
import { uiCall } from "@/server/ui-call";
import { AccountMenu } from "./account-menu";
import { HelpMenu } from "./help-menu";
import { InboxBadge } from "./inbox-badge";
import { pageTitle } from "./page-title";
import { OPEN_PALETTE } from "./palette-data";
import { SidebarRail } from "./sidebar-rail";
import { dropZone } from "./sidebar-order";
import { clampWidth, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, sidebarCookie, stepWidth, type SidebarSize } from "./sidebar-size";
import { SidebarWorkspaceSection } from "./sidebar-workspace";
import type { SupportInfo } from "./support-info";
import { TeamMenu } from "./team-menu";
import type { TeamOption } from "./team-menu-items";
import { ThemeToggle } from "./theme-toggle";
import { closedCookie, openOnNavigation } from "./workspace-open";
import { applyWorkspacePlan, planWorkspaceDrop, planWorkspaceStep, sortWorkspaces, type WorkspacePlan } from "./workspace-order";

const ROW_CLASS =
  "flex h-8 pointer-coarse:h-11 items-center gap-2 rounded-md px-2 text-sm transition-colors duration-100 hover:bg-sidebar-active hover:text-foreground [&_svg]:size-4 [&_svg]:text-muted-foreground";

export function NavLink({ href, icon, active, children }: { href: string; icon?: ReactNode; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(ROW_CLASS, active && "bg-sidebar-active font-medium text-foreground")}
    >
      {icon}
      <span className="flex min-w-0 flex-1 items-center truncate">{children}</span>
    </Link>
  );
}

/** Opens the ⌘K palette (CommandPalette, mounted once in the app shell, owns the shortcut). */
function SearchButton() {
  return (
    <button
      type="button"
      data-opens-palette=""
      aria-keyshortcuts="Meta+K Control+K"
      className="flex h-8 pointer-coarse:h-11 w-full items-center gap-2 rounded-md px-2 text-sm transition-colors duration-100 hover:bg-sidebar-active hover:text-foreground [&_svg]:size-4 [&_svg]:text-muted-foreground"
      onClick={() => window.dispatchEvent(new Event(OPEN_PALETTE))}
    >
      <SearchIcon />
      <span className="flex-1 truncate text-left">Search</span>
      <kbd aria-hidden className="rounded-sm border bg-muted px-1 font-mono text-xs text-muted-foreground">⌘K</kbd>
    </button>
  );
}

export interface SidebarTeam { teams: TeamOption[]; currentId: string; name: string; role: "admin" | "member" }

const SIDEBAR_CLASS = "flex-col bg-sidebar text-sidebar-foreground";
// A menu or popover opened from the floating sidebar renders outside it (a portal); moving onto it must not close it.
const OPEN_MENU = '[aria-haspopup][aria-expanded="true"]';
const PORTAL = "[data-radix-popper-content-wrapper]";
// A dialog opened from the floating sidebar (Delete workspace, Delete board, Move to folder) renders outside it too, and
// closing the sidebar would unmount it, so the sidebar stays out while one is open.
const OPEN_DIALOG = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]';

export function Sidebar({ workspaces, hiddenBoardIds, team, userName, userEmail, initialSize, closedWorkspaceIds, support }: {
  workspaces: SidebarWorkspace[];
  /** Workspaces closed in the sidebar, from the cookie (workspace-open.ts). */
  closedWorkspaceIds: string[];
  /** Boards the user hid from their own My Work (the board menu shows Show in my My Work for them). */
  hiddenBoardIds: string[];
  team: SidebarTeam; userName: string; userEmail: string; initialSize: SidebarSize;
  /** What Help knows about support (never the support form's token). */
  support: SupportInfo;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [size, setSize] = useState(initialSize);
  // One set for every copy of the content (pinned, peeking or the narrow-screen sheet), saved in a cookie and painted
  // by the server, so a refresh keeps closed workspaces closed, the open page's one included.
  const activeId = useMemo(() => workspaces.find((w) => pageInWorkspace(pathname, w))?.id, [workspaces, pathname]);
  const [closed, setClosed] = useState(() => new Set(closedWorkspaceIds));
  function setWorkspaceOpen(id: string, open: boolean) {
    const next = new Set(closed);
    if (open) next.delete(id);
    else next.add(id);
    setClosed(next);
    document.cookie = closedCookie(next, workspaces.map((w) => w.id));
  }
  // Moving to a page inside a closed workspace opens it and remembers that, so the page's row is in view. Not on load.
  const previousActive = useRef(activeId);
  useEffect(() => {
    const open = openOnNavigation(previousActive.current, activeId, closed);
    previousActive.current = activeId;
    if (open) setWorkspaceOpen(open, true);
    // Only when the page moves to another workspace; closing the open one by hand stays closed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);
  const content = { workspaces, hiddenBoardIds, team, userName, userEmail, pathname, closed, setWorkspaceOpen, support };

  function save(next: SidebarSize) {
    setSize(next);
    document.cookie = sidebarCookie(next);
  }
  const toggle = () => save({ ...size, hidden: !size.hidden });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "\\" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      e.preventDefault();
      save({ ...size, hidden: !size.hidden });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <>
      {size.hidden ? (
        <HiddenSidebar width={size.width} onShow={toggle} workspaces={workspaces} pathname={pathname} canDelete={team.role === "admin"} support={support}>
          {(pin) => <SidebarContent {...content} panelButton={pin} />}
        </HiddenSidebar>
      ) : (
        <ResizableSidebar width={size.width} onResize={(width) => save({ ...size, width })}>
          <SidebarContent {...content} panelButton={<PanelButton label="Hide sidebar" icon={<PanelLeftCloseIcon />} onClick={toggle} />} />
        </ResizableSidebar>
      )}
      {/* Narrow screens: a compact top bar; the menu button opens the same sidebar as a sheet from the left. */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-sidebar px-2 md:hidden">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            <Button size="icon" variant="ghost" aria-label="Open menu" className="size-11">
              <MenuIcon />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" showCloseButton={false} aria-describedby={undefined}
            className="w-72 max-w-[85vw] gap-0 bg-sidebar p-0 text-sidebar-foreground">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            {/* Following a link closes the sheet, also when it points at the page already open; so do Search and Help's
                rows (in a portal, but React still bubbles their clicks here). */}
            <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col"
              onClick={(e) => { if ((e.target as HTMLElement).closest("a, [data-opens-palette], [data-closes-sidebar]")) setMenuOpen(false); }}>
              <SidebarContent {...content} />
            </nav>
          </SheetContent>
        </Sheet>
        <span className="min-w-0 truncate text-sm font-semibold text-foreground">{pageTitle(pathname, workspaces, team.name)}</span>
      </header>
    </>
  );
}

function PanelButton({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="icon-xs" variant="ghost" aria-label={label} onClick={onClick} className="shrink-0 text-muted-foreground pointer-coarse:size-11">
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label} (⌘\)</TooltipContent>
    </Tooltip>
  );
}

function ResizableSidebar({ width, onResize, children }: { width: number; onResize(width: number): void; children: ReactNode }) {
  const navRef = useRef<HTMLElement>(null);
  return (
    <nav ref={navRef} aria-label="Main" style={{ width }} className={cn("relative hidden shrink-0 md:flex", SIDEBAR_CLASS)}>
      {children}
      <ResizeHandle navRef={navRef} width={width} onResize={onResize} />
    </nav>
  );
}

/** The sidebar's right edge. Dragging sets the width directly on the nav and saves it on release. */
function ResizeHandle({ navRef, width, onResize }: { navRef: RefObject<HTMLElement | null>; width: number; onResize(width: number): void }) {
  const drag = useRef<{ startX: number; startWidth: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      data-dragging={dragging || undefined}
      className="group/handle absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize touch-none outline-none"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { startX: e.clientX, startWidth: width, width };
        setDragging(true);
        document.body.style.cursor = "col-resize";
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d || !navRef.current) return;
        d.width = clampWidth(d.startWidth + e.clientX - d.startX);
        navRef.current.style.width = `${d.width}px`;
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        setDragging(false);
        document.body.style.cursor = "";
        if (d && d.width !== width) onResize(d.width);
      }}
      onDoubleClick={() => onResize(SIDEBAR_DEFAULT)}
      onKeyDown={(e) => {
        const next = stepWidth(e.key, width);
        if (next === null) return;
        e.preventDefault();
        onResize(next);
      }}
    >
      <div className="mx-auto h-full w-0.5 transition-colors duration-100 group-hover/handle:bg-border group-focus-visible/handle:bg-cell-focus group-data-[dragging]/handle:bg-cell-focus" />
    </div>
  );
}

/**
 * The hidden sidebar: a strip with a Show button and the rail's icons (My Work, Inbox, workspaces, Settings). Hovering
 * the strip's empty part slides the sidebar out over the page until the pointer leaves it; its own button pins it open.
 * While a workspace's menu is open, crossing the empty part on the way to it doesn't slide the sidebar out.
 */
function HiddenSidebar({ width, onShow, workspaces, pathname, canDelete, support, children }: {
  width: number; onShow(): void; workspaces: SidebarWorkspace[]; pathname: string; canDelete: boolean; support: SupportInfo; children(pin: ReactNode): ReactNode;
}) {
  const [peek, setPeek] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const later = (fn: () => void, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  const close = () => {
    if (wrapRef.current?.querySelector(OPEN_MENU) || document.querySelector(OPEN_DIALOG)) return;
    setPeek(false);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!peek) return;
    function onDown(e: PointerEvent) {
      const t = e.target as HTMLElement;
      if (!wrapRef.current?.contains(t) && !t.closest(PORTAL) && !document.querySelector(OPEN_DIALOG)) setPeek(false);
    }
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [peek]);

  return (
    <div
      ref={wrapRef}
      className="relative hidden w-10 shrink-0 flex-col items-center bg-sidebar py-1.5 md:flex"
      onPointerEnter={() => clearTimeout(timer.current)}
      onPointerLeave={() => later(close, 300)}
    >
      <div className="flex shrink-0 justify-center pb-1"><PanelButton label="Show sidebar" icon={<PanelLeftOpenIcon />} onClick={onShow} /></div>
      <SidebarRail workspaces={workspaces} pathname={pathname} canDelete={canDelete} support={support}>
        <div
          aria-hidden
          className="min-h-8 w-full flex-1"
          onPointerEnter={() => { if (!wrapRef.current?.querySelector(OPEN_MENU)) later(() => setPeek(true), 150); }}
        />
      </SidebarRail>
      {peek ? (
        <nav
          aria-label="Main"
          style={{ width }}
          className={cn("absolute inset-y-0 left-0 z-40 flex rounded-r-lg border-r shadow-lg duration-150 animate-in slide-in-from-left-4", SIDEBAR_CLASS)}
          onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setPeek(false); }}
        >
          {children(<PanelButton label="Keep sidebar open" icon={<PanelLeftOpenIcon />} onClick={onShow} />)}
        </nav>
      ) : null}
    </div>
  );
}

const WORKSPACE_KEY = "workspace:";

/** The workspace under the pointer and whether the dragged one lands before or after it; null over itself. */
function workspaceLanding(operation: DragMoveEvent["operation"]): { source: string; target: string; zone: "before" | "after" } | null {
  const source = String(operation.source?.id ?? "");
  const target = String(operation.target?.id ?? "");
  const element = (operation.target as { element?: Element } | null)?.element;
  if (!source.startsWith(WORKSPACE_KEY) || !target.startsWith(WORKSPACE_KEY) || !element || source === target) return null;
  const zone = dropZone(operation.position.current.y, element.getBoundingClientRect(), "board") === "before" ? "before" : "after";
  return { source: source.slice(WORKSPACE_KEY.length), target: target.slice(WORKSPACE_KEY.length), zone };
}

function SidebarContent({ workspaces, hiddenBoardIds, team, userName, userEmail, pathname, closed, setWorkspaceOpen, support, panelButton }: {
  workspaces: SidebarWorkspace[]; hiddenBoardIds: string[]; team: SidebarTeam; userName: string; userEmail: string; pathname: string;
  closed: Set<string>; setWorkspaceOpen(id: string, open: boolean): void; support: SupportInfo;
  /** Hide or pin the desktop sidebar, at the end of the team row. */
  panelButton?: ReactNode;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  // A move shows at once and holds until the server's next sidebar arrives (new `workspaces`), or rolls back.
  const [optimistic, setOptimistic] = useState<{ base: SidebarWorkspace[]; list: SidebarWorkspace[] } | null>(null);
  const current = useMemo(
    () => (optimistic?.base === workspaces ? optimistic.list : sortWorkspaces(workspaces)),
    [optimistic, workspaces],
  );
  const hidden = useMemo(() => new Set(hiddenBoardIds), [hiddenBoardIds]);
  const [drop, setDrop] = useState<{ id: string; zone: "before" | "after" } | null>(null);

  /** Shows the move, then saves it: the moved workspace, then any that renumber. */
  async function moveWorkspace(id: string, plan: WorkspacePlan | null) {
    if (!plan) return;
    setOptimistic({ base: workspaces, list: applyWorkspacePlan(current, id, plan) });
    for (const save of [{ id, position: plan.position }, ...plan.renumber]) {
      const res = await uiCall("workspaces.update", { workspaceId: save.id, position: save.position });
      if (!res.ok) {
        setOptimistic(null);
        toast.error(`We couldn't move that. ${res.message}`);
        break;
      }
    }
    router.refresh();
  }

  async function createWorkspace(name: string) {
    setCreating(false);
    const res = await uiCall("workspaces.create", { name });
    if (!res.ok) return void toast.error(res.message);
    router.refresh();
  }

  return (
    <>
      <div className="flex items-center gap-1 px-2 py-1.5">
        <div className="min-w-0 flex-1">
          <TeamMenu teams={team.teams} currentId={team.currentId} currentName={team.name} role={team.role} />
        </div>
        {panelButton}
      </div>
      <div className="space-y-0.5 px-2">
        <NavLink href="/my-work" icon={<HomeIcon />} active={pathname === "/my-work"}>My Work</NavLink>
        <NavLink href="/inbox" icon={<InboxIcon />} active={pathname === "/inbox"}><>Inbox<InboxBadge /></></NavLink>
      </div>
      <div className="mt-5 flex items-center justify-between px-4 text-xs font-medium text-muted-foreground">
        <span>Workspaces</span>
        <Button size="icon-xs" variant="ghost" aria-label="New workspace" onClick={() => setCreating(true)}>
          <PlusIcon />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {creating ? (
          <div className="py-1">
            <InlineInput placeholder="Workspace name" onSubmit={createWorkspace} onCancel={() => setCreating(false)} />
          </div>
        ) : null}
        <DragDropProvider
          sensors={[PointerSensor]}
          onDragMove={(event) => {
            const at = workspaceLanding(event.operation);
            setDrop((d) => (d?.id === at?.target && d?.zone === at?.zone ? d : at && { id: at.target, zone: at.zone }));
          }}
          onDragEnd={(event) => {
            setDrop(null);
            const at = event.canceled ? null : workspaceLanding(event.operation);
            if (at) void moveWorkspace(at.source, planWorkspaceDrop(current, at.source, at.target, at.zone));
          }}
        >
          {current.map((ws) => (
            <SidebarWorkspaceSection
              key={ws.id}
              workspace={ws}
              pathname={pathname}
              hiddenBoardIds={hidden}
              dragKey={`${WORKSPACE_KEY}${ws.id}`}
              dropZone={drop?.id === ws.id ? drop.zone : null}
              canStep={(dir) => planWorkspaceStep(current, ws.id, dir) !== null}
              onStep={(dir) => void moveWorkspace(ws.id, planWorkspaceStep(current, ws.id, dir))}
              open={!closed.has(ws.id)}
              onOpenChange={(open) => setWorkspaceOpen(ws.id, open)}
              canDelete={team.role === "admin"}
            />
          ))}
        </DragDropProvider>
        {workspaces.length === 0 && !creating ? (
          <p className="px-2 py-1 text-sm text-muted-foreground">No workspaces yet.</p>
        ) : null}
      </div>
      <div className="space-y-1 border-t p-2">
        <SearchButton />
        <NavLink href="/settings" icon={<SettingsIcon />} active={pathname.startsWith("/settings")}>Settings</NavLink>
        <HelpMenu
          info={support}
          variant="row"
          triggerClassName={cn(ROW_CLASS, "w-full cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-active data-[state=open]:text-foreground")}
        />
        <div className="flex items-center justify-between gap-1">
          <AccountMenu userName={userName} userEmail={userEmail} />
          <ThemeToggle />
        </div>
      </div>
    </>
  );
}
