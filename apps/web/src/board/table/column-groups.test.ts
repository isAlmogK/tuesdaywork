import { describe, expect, it } from "vitest";
import { groupColumnTypes, searchColumnTypes } from "./column-groups";

describe("groupColumnTypes", () => {
  it("puts the six everyday types first, in a fixed order", () => {
    const groups = groupColumnTypes(["rollup", "priority", "text", "tags", "status", "people", "date", "numbers", "formula"]);
    expect(groups.map((g) => g.title)).toEqual(["Essentials", "More", "Computed"]);
    expect(groups[0]!.types).toEqual(["text", "status", "people", "date", "numbers", "priority"]);
    expect(groups[1]!.types).toEqual(["tags"]);
    expect(groups[2]!.types).toEqual(["formula", "rollup"]);
  });

  it("leaves out a group with nothing in it", () => {
    expect(groupColumnTypes(["text"]).map((g) => g.title)).toEqual(["Essentials"]);
  });
});

describe("searchColumnTypes", () => {
  const LABELS: Record<string, string> = { text: "Text", status: "Status", phone: "Phone", long_text: "Long text" };
  const label = (t: string) => LABELS[t] ?? t;
  const types = ["text", "status", "phone", "long_text"];

  it("matches the name or the hint, ignoring case", () => {
    expect(searchColumnTypes(types, "TEXT", label)).toEqual(["text", "long_text"]);
    expect(searchColumnTypes(types, "where the work", label)).toEqual(["status"]);
  });

  it("keeps every type for an empty or blank query", () => {
    expect(searchColumnTypes(types, "  ", label)).toEqual(types);
  });

  it("finds nothing for a query that matches no name or hint", () => {
    expect(searchColumnTypes(types, "zzz", label)).toEqual([]);
  });
});
