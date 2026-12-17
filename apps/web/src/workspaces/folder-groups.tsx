import { FileTextIcon } from "lucide-react";
import Link from "next/link";
import { AppearanceSquare } from "@/components/appearance/appearance-square";
import { BoardRow, ROW } from "@/folders/contents-sections";
import type { WorkspaceFolder } from "@/lib/types";

/** Every folder of the workspace in tree order: its path as a heading (a link to the folder) over its own boards,
 *  then its own docs. */
export function FolderGroups({ folders }: { folders: WorkspaceFolder[] }) {
  return (
    <>
      {folders.map((f) => {
        const title = [...f.path, f.name].join(" / ");
        return (
          <section key={f.id} className="space-y-2">
            <h2 className="text-sm font-medium text-muted-foreground">
              <Link href={`/folders/${f.id}`} className="inline-flex max-w-full items-center gap-2 hover:text-foreground">
                <AppearanceSquare icon={f.icon} color={f.color} />
                <span className="truncate">{title}</span>
              </Link>
            </h2>
            {f.boards.length ? (
              <ul aria-label={`Boards in ${title}`} className="@container divide-y rounded-lg border">
                {f.boards.map((b) => <BoardRow key={b.id} board={b} />)}
              </ul>
            ) : null}
            {f.docs.length ? (
              <ul aria-label={`Docs in ${title}`} className="divide-y rounded-lg border">
                {f.docs.map((d) => (
                  <li key={d.id}><Link href={`/docs/${d.id}`} className={ROW}><FileTextIcon />{d.title}</Link></li>
                ))}
              </ul>
            ) : null}
            {f.boards.length + f.docs.length === 0 ? (
              <p className="rounded-lg border px-3 py-2 text-sm text-muted-foreground">No boards or docs</p>
            ) : null}
          </section>
        );
      })}
    </>
  );
}
