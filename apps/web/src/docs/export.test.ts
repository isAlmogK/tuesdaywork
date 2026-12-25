import { expect, test } from "vitest";
import { docMarkdown, fileBase } from "./export";

const A = "5f0c2b8e-0000-4000-8000-00000000000a";
const B = "5f0c2b8e-0000-4000-8000-00000000000b";
const links = { [A]: { boardId: "board1" }, [B]: null };
const md = (title: string, body: string) => docMarkdown({ title, body, links, origin: "https://tuesday.example" });

test("the title is the first heading, once", () => {
  expect(md("Plan", "First line.")).toBe("# Plan\n\nFirst line.\n");
  expect(md("Plan", "# Plan\n\nFirst line.\n")).toBe("# Plan\n\nFirst line.\n");
  expect(md("Plan", "")).toBe("# Plan\n");
});

test("links to items point at the web app, and a link to a deleted item keeps its words", () => {
  expect(md("Plan", `See [Ship \\[v2\\]](tuesday://item/${A}) and [Old one](tuesday://item/${B}).`))
    .toBe(`# Plan\n\nSee [Ship \\[v2\\]](https://tuesday.example/boards/board1?item=${A}) and Old one.\n`);
});

test("a bare item address becomes a web address, or stays as it is when the item is gone", () => {
  expect(md("Plan", `tuesday://item/${A}`)).toBe(`# Plan\n\nhttps://tuesday.example/boards/board1?item=${A}\n`);
  expect(md("Plan", `tuesday://item/${B}`)).toBe(`# Plan\n\ntuesday://item/${B}\n`);
});

test("a file name drops what file systems refuse and never ends up empty", () => {
  expect(fileBase("Q1: plan / review?")).toBe("Q1 plan review");
  expect(fileBase("..")).toBe("Untitled");
  expect(fileBase("  Résumé  ")).toBe("Résumé");
  expect(fileBase("a".repeat(200))).toHaveLength(100);
  expect(fileBase("CON")).toBe("CON_");
  expect(fileBase("con.notes")).toBe("con_.notes");
});
