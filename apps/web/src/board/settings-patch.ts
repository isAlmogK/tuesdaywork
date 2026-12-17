/** columns.update merges settings over the stored ones, so a key the UI dropped (Automatic decimals, no done label)
 *  is sent as null to remove it. */
export function settingsPatch(before: Record<string, unknown> | undefined, next: Record<string, unknown>): Record<string, unknown> {
  const patch: Record<string, unknown> = { ...next };
  for (const key of Object.keys(before ?? {})) if (!(key in next)) patch[key] = null;
  return patch;
}
