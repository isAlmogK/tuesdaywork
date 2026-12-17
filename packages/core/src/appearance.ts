// Icons and colors for workspaces, boards and folders. This file has no imports on purpose: the web app's Client Components
// import it at runtime through `@tuesday/core/appearance`. Every icon is a canonical Lucide name (not an alias).
export const APPEARANCE_ICONS = [
  "folder", "layout-grid", "briefcase", "rocket", "target", "flag", "calendar", "clipboard-list", "list-checks", "kanban",
  "chart-column", "trending-up", "users", "user", "building", "house", "globe", "megaphone", "mail", "message-square",
  "phone", "shopping-cart", "package", "truck", "wrench", "settings", "code", "bug", "database", "cloud",
  "shield", "lock", "lightbulb", "star", "heart", "book-open", "graduation-cap", "palette", "camera", "image",
  "file-text", "notebook-pen", "inbox", "archive", "bell", "clock", "dollar-sign", "credit-card", "wallet", "zap",
  "flame", "sparkles", "trophy", "gift", "coffee", "plane", "map", "compass", "leaf", "sun",
  // Added 2026-11-28, by area: sales and finance, marketing and content, legal, design, engineering, product, HR,
  // support, operations, events, personal.
  "handshake", "badge-dollar-sign", "receipt", "piggy-bank", "banknote", "calculator", "chart-pie", "chart-line", "landmark", "store",
  "presentation", "newspaper", "send", "video", "mic", "pen-line", "tag", "scale", "gavel", "signature",
  "pen-tool", "brush", "layers", "monitor", "smartphone", "server", "cpu", "terminal", "git-branch", "git-pull-request",
  "bot", "workflow", "flask-conical", "puzzle", "layout-dashboard", "gauge", "activity", "user-plus", "id-card", "award",
  "medal", "headset", "life-buoy", "message-circle", "box", "warehouse", "factory", "hammer", "hard-hat", "clipboard-check",
  "calendar-check", "timer", "hourglass", "party-popper", "ticket", "dumbbell", "utensils", "car", "map-pin", "paw-print",
] as const;
export type AppearanceIcon = (typeof APPEARANCE_ICONS)[number];

// The label palette's names (globals.css has a --label-<color> token pair for each).
export const APPEARANCE_COLORS = [
  "gray", "blue", "green", "orange", "red", "purple", "pink", "teal", "yellow", "indigo", "lime", "amber", "cyan", "sky", "violet", "rose",
] as const;
export type AppearanceColor = (typeof APPEARANCE_COLORS)[number];

export const WORKSPACE_APPEARANCE = { icon: "folder", color: "gray" } as const satisfies { icon: AppearanceIcon; color: AppearanceColor };
export const BOARD_APPEARANCE = { icon: "layout-grid", color: "blue" } as const satisfies { icon: AppearanceIcon; color: AppearanceColor };
export const FOLDER_APPEARANCE = { icon: "folder", color: "gray" } as const satisfies { icon: AppearanceIcon; color: AppearanceColor };
