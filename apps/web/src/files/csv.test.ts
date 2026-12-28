import { expect, test } from "vitest";
import { parseCsv } from "./csv";

const rows = (text: string, max = 100) => parseCsv(text, max).rows;

test("quotes hold separators, line breaks and doubled quotes", () => {
  expect(rows('name,note\r\n"Koren, A","said ""hi""\nand left"\r\n')).toEqual([["name", "note"], ["Koren, A", 'said "hi"\nand left']]);
  expect(rows('a,"",c\n,,')).toEqual([["a", "", "c"], ["", "", ""]]);
  expect(rows('5" pipe,x')).toEqual([['5" pipe', "x"]]);
});

test("the first line decides between comma, semicolon and tab", () => {
  expect(rows("a;b;c\n1,5;2;3")).toEqual([["a", "b", "c"], ["1,5", "2", "3"]]);
  expect(rows("a\tb\n1\t2, 3")).toEqual([["a", "b"], ["1", "2, 3"]]);
  expect(rows('"x;y;z",b\n1,2')).toEqual([["x;y;z", "b"], ["1", "2"]]);
  expect(rows("one\ntwo")).toEqual([["one"], ["two"]]);
});

test("short rows are filled, blank lines are left out", () => {
  expect(rows("a,b,c\n1\n\n1,2,3,4\n\n")).toEqual([["a", "b", "c", ""], ["1", "", "", ""], ["1", "2", "3", "4"]]);
  expect(rows("")).toEqual([]);
});

test("stops at the limit and says there is more", () => {
  expect(parseCsv("h\n1\n2\n3\n", 3)).toEqual({ rows: [["h"], ["1"], ["2"]], more: true });
  expect(parseCsv("h\n1\n2\n\n", 3)).toEqual({ rows: [["h"], ["1"], ["2"]], more: false });
});
