import type { FileInfo } from "@/lib/types";

/** The files of a Files cell in cell order. Ids without loaded details (just deleted, say) are skipped. */
export function cellFiles(value: unknown, files: Record<string, FileInfo>): FileInfo[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((id) => (typeof id === "string" && files[id] ? [files[id]] : []));
}
