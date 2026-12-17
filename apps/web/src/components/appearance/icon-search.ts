import { APPEARANCE_ICONS, type AppearanceIcon } from "@tuesday/core/appearance";

/** Words people search by that aren't in the icon names: a team or kind of work, and the icons that fit it. */
export const ICON_KEYWORDS: Record<string, readonly AppearanceIcon[]> = {
  money: ["dollar-sign", "credit-card", "wallet", "badge-dollar-sign", "receipt", "piggy-bank", "banknote", "calculator", "landmark"],
  finance: ["dollar-sign", "credit-card", "wallet", "badge-dollar-sign", "receipt", "piggy-bank", "banknote", "calculator", "landmark", "chart-pie"],
  sales: ["target", "trending-up", "shopping-cart", "handshake", "badge-dollar-sign", "store", "tag"],
  marketing: ["megaphone", "mail", "presentation", "newspaper", "send", "video", "tag"],
  content: ["file-text", "notebook-pen", "camera", "image", "newspaper", "video", "mic", "pen-line"],
  legal: ["file-text", "scale", "gavel", "signature"],
  people: ["users", "user", "user-plus", "id-card", "award"],
  hr: ["users", "user", "graduation-cap", "user-plus", "id-card", "award", "medal"],
  hiring: ["users", "user", "user-plus", "id-card"],
  engineering: ["code", "bug", "database", "cloud", "server", "cpu", "terminal", "git-branch", "git-pull-request", "workflow"],
  dev: ["code", "bug", "database", "cloud", "server", "cpu", "terminal", "git-branch", "git-pull-request"],
  ai: ["sparkles", "zap", "bot", "workflow"],
  design: ["palette", "image", "pen-tool", "brush", "layers"],
  product: ["rocket", "kanban", "lightbulb", "flask-conical", "puzzle", "layout-dashboard", "gauge"],
  support: ["phone", "message-square", "inbox", "headset", "life-buoy", "message-circle"],
  help: ["life-buoy", "headset", "message-circle"],
  ops: ["package", "truck", "wrench", "settings", "box", "warehouse", "factory", "hammer", "hard-hat", "clipboard-check"],
  operations: ["package", "truck", "wrench", "settings", "box", "warehouse", "factory", "hammer", "hard-hat", "clipboard-check"],
  events: ["calendar", "clock", "gift", "calendar-check", "timer", "hourglass", "party-popper", "ticket"],
  analytics: ["chart-column", "trending-up", "chart-pie", "chart-line", "gauge", "activity"],
  report: ["chart-column", "file-text", "chart-pie", "chart-line", "presentation"],
  travel: ["plane", "map", "compass", "car", "map-pin"],
  personal: ["house", "heart", "star", "coffee", "sun", "dumbbell", "utensils", "car", "paw-print"],
  home: ["house"],
  security: ["shield", "lock"],
};

/**
 * Icons whose name contains the query, or that a keyword starting with the query points at (any case; spaces match
 * dashes), in the list's order.
 */
export function filterIcons(query: string): AppearanceIcon[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, "-");
  if (!q) return [...APPEARANCE_ICONS];
  const byKeyword = new Set(Object.entries(ICON_KEYWORDS).filter(([word]) => word.startsWith(q)).flatMap(([, names]) => names));
  return APPEARANCE_ICONS.filter((name) => name.includes(q) || byKeyword.has(name));
}
