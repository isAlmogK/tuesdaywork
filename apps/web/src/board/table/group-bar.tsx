import { solidColor } from "@/columns/shared/label-colors";

/**
 * The group's 4px solid bar down the left edge of its rows, its add row and its summary row. An element, not an
 * inline box-shadow, so the sticky cell keeps its Tailwind ring and edge shadow. The parent must be positioned.
 */
export function GroupBar({ color }: { color: string }) {
  return <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1" style={{ backgroundColor: solidColor(color) }} />;
}
