/** The closing line of Shut down: "5 done today · 2 moved to tomorrow", with zero counts left out. */
export function shutdownSummary(done: number, moved: number): string {
  const parts = [done ? `${done} done today` : "", moved ? `${moved} moved to tomorrow` : ""].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Nothing left for today.";
}
