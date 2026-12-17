/**
 * The case study's list of stories (case-study-section.tsx) is a list of tabs. It reads down, but both arrow pairs move
 * through it, as a person may try either. Arrows wrap; Home and End jump. Null for other keys.
 */
export function nextWorkspace(current: number, key: string, count: number): number | null {
  if (key === "ArrowDown" || key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowUp" || key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** The team's board count: every workspace's boards added up. */
export const boardTotal = (workspaces: readonly { boards: number }[]) => workspaces.reduce((n, w) => n + w.boards, 0);
