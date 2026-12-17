import type { DocSummary } from "@/lib/types";

/** The doc ids a Doc cell stores; anything else is no ids. */
export function docIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];
}

/** The docs of a Doc cell in cell order. Ids without loaded details (deleted docs) are skipped. */
export function cellDocs(value: unknown, docs: Record<string, DocSummary>): DocSummary[] {
  return docIds(value).flatMap((id) => (docs[id] ? [docs[id]] : []));
}

export const withDoc = (ids: string[], id: string): string[] => (ids.includes(id) ? ids : [...ids, id]);
export const withoutDoc = (ids: string[], id: string): string[] => ids.filter((x) => x !== id);
