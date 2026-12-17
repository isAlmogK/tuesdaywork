import { expect, test } from "vitest";
import { cardFields } from "./card-fields";

const col = (id: string, type: string) => ({ id, type });

test("cards show the first visible People and Date columns", () => {
  const owner = col("o", "people");
  const due = col("d", "date");
  expect(cardFields([col("s", "status"), owner, col("o2", "people"), col("t", "timeline"), due])).toEqual({ people: owner, date: due });
});

test("a hidden column is not in the list, so the card leaves that field out", () => {
  expect(cardFields([col("s", "status"), col("d", "date")])).toEqual({ people: undefined, date: col("d", "date") });
  expect(cardFields([])).toEqual({ people: undefined, date: undefined });
});
