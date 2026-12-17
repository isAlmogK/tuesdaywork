import type { SidebarWorkspace } from "@/lib/types";

const FIXED: Record<string, string> = { "/my-work": "My Work", "/inbox": "Inbox" };

/** The title the narrow-screen top bar shows for a route: the page's own name, or the board, doc, folder or workspace name. */
export function pageTitle(pathname: string, workspaces: SidebarWorkspace[], fallback: string): string {
  if (FIXED[pathname]) return FIXED[pathname];
  if (pathname.startsWith("/settings")) return "Settings";
  const [, kind, id] = pathname.split("/");
  for (const ws of workspaces) {
    const name =
      kind === "boards" ? ws.boards.find((b) => b.id === id)?.name
      : kind === "docs" ? ws.docs.find((d) => d.id === id)?.title
      : kind === "folders" ? ws.folders.find((f) => f.id === id)?.name
      : kind === "workspaces" ? (ws.id === id ? ws.name : undefined)
      : undefined;
    if (name) return name;
  }
  return fallback;
}
