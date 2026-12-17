import { expect, test } from "vitest";
import { settingsPatch } from "./settings-patch";

test("settingsPatch sends the new settings and nulls the keys the UI dropped, so the server removes them", () => {
  const labels = [{ id: "l1", name: "Done", color: "green" }];
  expect(settingsPatch({ labels, doneLabelId: "l1", width: 200 }, { labels, width: 240 })).toEqual({ labels, width: 240, doneLabelId: null });
  // Choosing done labels drops the older single doneLabelId, so it goes as null.
  expect(settingsPatch({ labels, doneLabelId: "l1" }, { labels, doneLabelIds: ["l1"] })).toEqual({ labels, doneLabelIds: ["l1"], doneLabelId: null });
  expect(settingsPatch({ unit: "$", decimals: 2 }, { unit: "$" })).toEqual({ unit: "$", decimals: null });
  expect(settingsPatch(undefined, { width: 200 })).toEqual({ width: 200 });
  expect(settingsPatch({ width: 200 }, { width: 200 })).toEqual({ width: 200 });
});
