// The desktop sidebar's width and hidden state, kept in a cookie so the app layout paints it right the first time.
// No imports: the server layout and the client sidebar both use it.

export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 400;
export const SIDEBAR_DEFAULT = 240;
export const SIDEBAR_COOKIE = "tuesday_sidebar";
const STEP = 16;

export interface SidebarSize { width: number; hidden: boolean }

export function clampWidth(px: number): number {
  if (!Number.isFinite(px)) return SIDEBAR_DEFAULT;
  return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(px)));
}

/** The width a key moves the resize handle to, or null for keys it doesn't handle. */
export function stepWidth(key: string, width: number): number | null {
  if (key === "ArrowRight") return clampWidth(width + STEP);
  if (key === "ArrowLeft") return clampWidth(width - STEP);
  if (key === "Home") return SIDEBAR_MIN;
  if (key === "End") return SIDEBAR_MAX;
  return null;
}

/** "320" or "320h" (hidden); anything else is the default. */
export function parseSidebarCookie(value: string | undefined): SidebarSize {
  const m = /^(\d{1,4})(h?)$/.exec(value ?? "");
  return m ? { width: clampWidth(Number(m[1])), hidden: m[2] === "h" } : { width: SIDEBAR_DEFAULT, hidden: false };
}

export function sidebarCookie(size: SidebarSize): string {
  return `${SIDEBAR_COOKIE}=${size.width}${size.hidden ? "h" : ""}; path=/; max-age=31536000; samesite=lax`;
}
