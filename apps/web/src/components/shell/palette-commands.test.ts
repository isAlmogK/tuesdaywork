import { afterEach, expect, test, vi } from "vitest";
import { availableCommands, openPageShortcuts, PALETTE_COMMANDS, pageHasShortcuts } from "./palette-commands";
import { OPEN_SUPPORT } from "./support-info";

vi.mock("@/lib/sign-out", () => ({ signOut: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

/** A page whose keyboard button is on screen (or hidden, with no client rects). */
function page(visible: boolean) {
  const button = { getClientRects: () => (visible ? [{}] : []), click: vi.fn() };
  vi.stubGlobal("document", { querySelectorAll: () => [button] });
  return button;
}

test("Contact support is in the palette, found by help, and opens the support dialog", () => {
  const command = PALETTE_COMMANDS.find((c) => c.id === "support")!;
  expect(command.title).toBe("Contact support");
  expect(command.keywords).toContain("help");
  const dispatchEvent = vi.fn();
  vi.stubGlobal("window", { dispatchEvent });
  command.run({ push: vi.fn(), toggleTheme: vi.fn() });
  expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: OPEN_SUPPORT }));
});

test("Show keyboard shortcuts only where the page has that button on screen", () => {
  page(false);
  expect(pageHasShortcuts()).toBe(false);
  expect(availableCommands().map((c) => c.id)).not.toContain("shortcuts");
  expect(availableCommands().map((c) => c.id)).toContain("support");
  const button = page(true);
  expect(pageHasShortcuts()).toBe(true);
  expect(availableCommands().map((c) => c.id)).toContain("shortcuts");
  openPageShortcuts();
  expect(button.click).toHaveBeenCalledTimes(1);
});

test("outside a browser nothing has shortcuts", () => {
  expect(pageHasShortcuts()).toBe(false);
  expect(() => openPageShortcuts()).not.toThrow();
});
