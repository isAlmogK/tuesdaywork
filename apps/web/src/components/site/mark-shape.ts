// The Tuesday mark as data, with no imports, so the logo, icon.svg, the PNG icons and the share cards draw the same
// shape. It is a placeholder: a new mark replaces it here (and in app/icon.svg, which seo.test.ts checks against it).

/** The ink field and the white of the T. */
export const MARK_INK = "#14213a";
export const MARK_WHITE = "#ffffff";

/** A 24 grid: a rounded square, then a header bar over a column, like a board's first row. */
export const MARK_GRID = 24;
export const MARK_RADIUS = 4;
export const MARK_CELLS = [
  { x: 5, y: 5.5, width: 14, height: 3.5, rx: 1 },
  { x: 10.25, y: 10.75, width: 3.5, height: 8, rx: 1 },
] as const;

/** The PNG icon sizes the manifest lists (app/icons/[size]). */
export const ICON_SIZES = [192, 512] as const;

/**
 * The mark as standalone SVG markup: icon.svg, and the image the PNG icons and cards draw. Like the logo (the square in
 * the text colour, the T in the page's), it flips on a dark field: the cards pass `{ square: MARK_WHITE, cells: MARK_INK }`.
 */
export function markSvg({ square = MARK_INK, cells = MARK_WHITE }: { square?: string; cells?: string } = {}): string {
  const rects = MARK_CELLS.map((c) => `<rect x="${c.x}" y="${c.y}" width="${c.width}" height="${c.height}" rx="${c.rx}" fill="${cells}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MARK_GRID} ${MARK_GRID}">` +
    `<rect width="${MARK_GRID}" height="${MARK_GRID}" rx="${MARK_RADIUS}" fill="${square}"/>${rects}</svg>`;
}

/** The mark as a data URI for an `<img>` inside ImageResponse. */
export const markDataUri = (colors?: { square?: string; cells?: string }) => `data:image/svg+xml;base64,${btoa(markSvg(colors))}`;
