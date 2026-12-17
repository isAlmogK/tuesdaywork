import { expect, test } from "vitest";
import { APPEARANCE_COLORS, APPEARANCE_ICONS, BOARD_APPEARANCE, FOLDER_APPEARANCE, WORKSPACE_APPEARANCE } from "../src/appearance.ts";

test("120 curated icons, unique and in Lucide's kebab-case", () => {
  expect(APPEARANCE_ICONS).toHaveLength(120);
  expect(new Set(APPEARANCE_ICONS).size).toBe(120);
  for (const name of APPEARANCE_ICONS) expect(name).toMatch(/^[a-z]+(-[a-z0-9]+)*$/);
});

test("the first 60 icons stay, in order: boards and workspaces store these names", () => {
  expect(APPEARANCE_ICONS.slice(0, 60)).toEqual([
    "folder", "layout-grid", "briefcase", "rocket", "target", "flag", "calendar", "clipboard-list", "list-checks", "kanban",
    "chart-column", "trending-up", "users", "user", "building", "house", "globe", "megaphone", "mail", "message-square",
    "phone", "shopping-cart", "package", "truck", "wrench", "settings", "code", "bug", "database", "cloud",
    "shield", "lock", "lightbulb", "star", "heart", "book-open", "graduation-cap", "palette", "camera", "image",
    "file-text", "notebook-pen", "inbox", "archive", "bell", "clock", "dollar-sign", "credit-card", "wallet", "zap",
    "flame", "sparkles", "trophy", "gift", "coffee", "plane", "map", "compass", "leaf", "sun",
  ]);
});

test("16 named colors, and the defaults come from the lists", () => {
  expect(APPEARANCE_COLORS).toEqual([
    "gray", "blue", "green", "orange", "red", "purple", "pink", "teal", "yellow", "indigo", "lime", "amber", "cyan", "sky", "violet", "rose",
  ]);
  expect(WORKSPACE_APPEARANCE).toEqual({ icon: "folder", color: "gray" });
  expect(BOARD_APPEARANCE).toEqual({ icon: "layout-grid", color: "blue" });
  expect(FOLDER_APPEARANCE).toEqual({ icon: "folder", color: "gray" });
  for (const d of [WORKSPACE_APPEARANCE, BOARD_APPEARANCE, FOLDER_APPEARANCE]) {
    expect(APPEARANCE_ICONS).toContain(d.icon);
    expect(APPEARANCE_COLORS).toContain(d.color);
  }
});
