/** A one-line summary of an action's output, for clients that show text rather than structured content. */
export function summarize(action: string, output: unknown): string {
  if (!output || typeof output !== "object") return `${action}: done.`;
  const o = output as Record<string, unknown>;
  if (o.deleted === true) return `${action}: deleted.`;
  if (o.undone === true) return `${action}: undone.`;
  const keys = Object.keys(o);
  const only = keys.length === 1 ? o[keys[0]!] : undefined;
  if (Array.isArray(only)) return `${action}: ${only.length} ${keys[0]}.`;
  if (typeof o.id === "string" && typeof o.name === "string") return `${action}: "${o.name}" (${o.id}).`;
  return `${action}: done.`;
}
