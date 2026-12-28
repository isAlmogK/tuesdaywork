import { FileTextIcon, PaperclipIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { relativeTime } from "@/board/panel/update-format";
import { AppearanceSquare } from "@/components/appearance/appearance-square";
import { FileLink } from "@/files/file-link";
import { formatSize } from "@/files/upload";
import type { BoardSummary, FolderContents } from "@/lib/types";
import { StatusBar } from "./status-bar";

export function Section({ title, children, count }: { title: string; children: ReactNode; count: number }) {
  if (count === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">{title}</h2>
      <ul aria-label={title} className="@container divide-y rounded-lg border">{children}</ul>
    </section>
  );
}

/** "Updated 5m ago", "Updated 3h ago", "Updated yesterday", "Updated Nov 26". */
function updatedLabel(iso: string, now: number = Date.now()): string {
  const when = relativeTime(iso, now);
  if (/^\d+[mh]$/.test(when)) return `Updated ${when} ago`;
  return `Updated ${when === "Yesterday" ? "yesterday" : when}`;
}

export const ROW = "flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50 [&_svg]:size-4 [&_svg]:text-muted-foreground";
// A board's or subfolder's icon keeps its own colour, so no muted svg here.
export const BOARD_ROW = "flex items-center gap-2 px-3 py-2 text-sm hover:bg-muted/50";

export function BoardRow({ board: b }: { board: BoardSummary }) {
  return (
    <li>
      <Link href={`/boards/${b.id}`} className={BOARD_ROW}>
        <AppearanceSquare icon={b.icon} color={b.color} />
        <span className="min-w-24 flex-1 truncate">{b.name}</span>
        <StatusBar status={b.status} />
        {b.overdue > 0 ? <span className="whitespace-nowrap text-xs font-medium tabular-nums text-destructive">{b.overdue} overdue</span> : null}
        <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{b.itemCount} item{b.itemCount === 1 ? "" : "s"}</span>
        {/* The list's width, not the window's: the workspace page's board column is narrower than the folder page. */}
        <span className="hidden whitespace-nowrap text-xs text-muted-foreground @xl:inline" suppressHydrationWarning>{updatedLabel(b.updatedAt)}</span>
      </Link>
    </li>
  );
}

/** A folder's or a workspace's contents: Boards, Folders, Docs, Files; a section with nothing in it isn't shown.
 *  `folders` is left out by the workspace page, which shows folder groups instead. */
export function ContentsSections({ boards, folders, docs, files }: Pick<FolderContents, "boards" | "docs" | "files"> & { folders?: FolderContents["folders"] }) {
  return (
    <>
      <Section title="Boards" count={boards.length}>
        {boards.map((b) => <BoardRow key={b.id} board={b} />)}
      </Section>
      <Section title="Folders" count={folders?.length ?? 0}>
        {(folders ?? []).map((f) => (
          <li key={f.id}><Link href={`/folders/${f.id}`} className={BOARD_ROW}><AppearanceSquare icon={f.icon} color={f.color} />{f.name}</Link></li>
        ))}
      </Section>
      <Section title="Docs" count={docs.length}>
        {docs.map((d) => (
          <li key={d.id}><Link href={`/docs/${d.id}`} className={ROW}><FileTextIcon />{d.title}</Link></li>
        ))}
      </Section>
      <Section title="Files" count={files.length}>
        {files.map((f) => (
          <li key={f.id}>
            <FileLink fileId={f.id} className={ROW}>
              <PaperclipIcon />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <span className="text-xs text-muted-foreground">{formatSize(f.size)}</span>
            </FileLink>
          </li>
        ))}
      </Section>
    </>
  );
}
