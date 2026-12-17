import Link from "next/link";
import { displayName } from "@/columns/people/value";
import { timeAgo } from "@/lib/time";
import type { Member, OverviewActivity } from "@/lib/types";
import { activitySentence, actorName } from "./activity-sentence";

/** The latest changes to the workspace's items and boards; each row opens the item or the board. */
export function WorkspaceActivity({ entries, members }: { entries: OverviewActivity[]; members: Member[] }) {
  if (entries.length === 0) return null;
  const names = new Map(members.map((m) => [m.userId, displayName(m)]));
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">Recent activity</h2>
      <ul aria-label="Recent activity" className="divide-y rounded-lg border">
        {entries.map((e) => (
          <li key={e.id}>
            <Link href={e.item ? `/boards/${e.boardId}?item=${e.item.id}` : `/boards/${e.boardId}`} className="block px-3 py-2 hover:bg-muted/50">
              <span className="block text-sm">
                <span className="font-medium">{actorName(e, names)}</span> {activitySentence(e)}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {e.boardName} · {/* Relative time can tick over between the server render and hydration. */}
                <time dateTime={e.createdAt} suppressHydrationWarning>{timeAgo(e.createdAt)}</time>
                {e.undoneAt ? " · undone" : ""}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
