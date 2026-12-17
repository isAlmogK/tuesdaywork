/** The value to save from an inline edit, or null when nothing should be saved. */
export function resolveInlineEdit(original: string, draft: string): string | null {
  const next = draft.trim();
  return next && next !== original.trim() ? next : null;
}
