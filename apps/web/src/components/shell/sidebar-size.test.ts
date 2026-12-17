import { expect, test } from "vitest";
import { clampWidth, parseSidebarCookie, sidebarCookie, SIDEBAR_DEFAULT, stepWidth } from "./sidebar-size";

test("the width stays between 200 and 400px and rounds to whole pixels", () => {
  expect(clampWidth(120)).toBe(200);
  expect(clampWidth(512)).toBe(400);
  expect(clampWidth(287.6)).toBe(288);
  expect(clampWidth(Number.NaN)).toBe(SIDEBAR_DEFAULT);
});

test("arrow keys move 16px, Home and End jump to the ends, other keys do nothing", () => {
  expect(stepWidth("ArrowRight", 240)).toBe(256);
  expect(stepWidth("ArrowLeft", 208)).toBe(200);
  expect(stepWidth("Home", 300)).toBe(200);
  expect(stepWidth("End", 300)).toBe(400);
  expect(stepWidth("Enter", 300)).toBeNull();
});

test("the cookie keeps the width and whether the sidebar is hidden", () => {
  expect(parseSidebarCookie(undefined)).toEqual({ width: 240, hidden: false });
  expect(parseSidebarCookie("320")).toEqual({ width: 320, hidden: false });
  expect(parseSidebarCookie("320h")).toEqual({ width: 320, hidden: true });
  expect(parseSidebarCookie("9000h")).toEqual({ width: 400, hidden: true });
  expect(parseSidebarCookie("junk")).toEqual({ width: 240, hidden: false });
  expect(sidebarCookie({ width: 320, hidden: true })).toBe("tuesday_sidebar=320h; path=/; max-age=31536000; samesite=lax");
});
