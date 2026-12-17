import { describe, expect, it } from "vitest";
import { foldFields } from "./fold-fields";

const col = (id: string, type: string, title = id) => ({ id, type, title, position: 0, scope: "item", settings: {} }) as never;

describe("foldFields", () => {
  const columns = [col("owner", "people"), col("status", "status"), col("due", "date"), col("prio", "status", "Priority"), col("budget", "numbers"), col("notes", "text"), col("review", "date"), col("tags", "tags")];

  it("shows fields with a value and the first Status, People and Date, and folds the rest", () => {
    const { shown, folded } = foldFields(columns, { budget: 300, tags: [] });
    expect(shown.map((c: { id: string }) => c.id)).toEqual(["owner", "status", "due", "budget"]);
    expect(folded.map((c: { id: string }) => c.id)).toEqual(["prio", "notes", "review", "tags"]);
  });

  it("does not take a Status column titled Priority as the status to keep", () => {
    // Three empty text fields as well, so enough fold for the rule to apply.
    const { shown } = foldFields([col("prio", "status", "Priority"), col("stage", "status"), col("a", "text"), col("b", "text"), col("c", "text")], {});
    expect(shown.map((c: { id: string }) => c.id)).toEqual(["stage"]);
  });

  it("treats null, empty text, an empty list and an empty object as no value", () => {
    const { folded } = foldFields([col("a", "text"), col("b", "text"), col("c", "tags"), col("d", "location")], { a: null, b: "", c: [], d: {} });
    expect(folded).toHaveLength(4);
  });

  it("folds nothing when three or fewer would fold", () => {
    const { shown, folded } = foldFields([col("status", "status"), col("a", "text"), col("b", "text")], {});
    expect(shown).toHaveLength(3);
    expect(folded).toHaveLength(0);
  });
});
