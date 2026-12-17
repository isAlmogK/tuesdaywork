import { APPEARANCE_ICONS } from "@tuesday/core/appearance";
import { LayoutGridIcon, RocketIcon } from "lucide-react";
import { expect, test } from "vitest";
import { APPEARANCE_ICON_COMPONENTS, iconFor } from "./icons";

test("every curated icon has a Lucide component", () => {
  for (const name of APPEARANCE_ICONS) expect(APPEARANCE_ICON_COMPONENTS[name], name).toBeDefined();
  expect(Object.keys(APPEARANCE_ICON_COMPONENTS)).toHaveLength(APPEARANCE_ICONS.length);
});

test("every curated name is Lucide's canonical name, not an alias", () => {
  // Lucide names each component after its canonical icon, so an alias (home for house) would show a different name.
  const pascal = (name: string) => name.split("-").map((p) => p[0]!.toUpperCase() + p.slice(1)).join("");
  for (const name of APPEARANCE_ICONS) expect(APPEARANCE_ICON_COMPONENTS[name].displayName, name).toBe(pascal(name));
});

test("iconFor falls back to layout-grid for unknown names", () => {
  expect(iconFor("rocket")).toBe(RocketIcon);
  expect(iconFor("not-an-icon")).toBe(LayoutGridIcon);
});
