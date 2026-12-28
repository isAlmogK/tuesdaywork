import { expect, test } from "vitest";
import { fileKind, isTextKind } from "../src/file-kind.ts";

test("Markdown by type, or by name when the browser sent none", () => {
  for (const mime of ["text/markdown", "text/plain", "application/octet-stream", ""]) expect(fileKind(mime, "Plan.MD"), mime).toBe("markdown");
  expect(fileKind("text/x-markdown", "notes")).toBe("markdown");
  expect(fileKind("", "notes.markdown")).toBe("markdown");
});

test("CSV, also as Windows sends it", () => {
  expect(fileKind("text/csv", "a")).toBe("csv");
  expect(fileKind("application/vnd.ms-excel", "leads.csv")).toBe("csv");
  expect(fileKind("application/octet-stream", "leads.tsv")).toBe("csv");
  expect(fileKind("application/vnd.ms-excel", "old.xls")).toBe("none");
});

test("plain text", () => {
  expect(fileKind("application/json", "a.json")).toBe("text");
  expect(fileKind("", "server.log")).toBe("text");
  expect(fileKind("text/x-python", "a.py")).toBe("text");
  expect(["markdown", "csv", "text", "image", "pdf", "none"].filter((k) => isTextKind(k as never))).toEqual(["markdown", "csv", "text"]);
});

test("images and PDFs", () => {
  expect(fileKind("image/PNG", "a.png")).toBe("image");
  expect(fileKind("image/png", "a.md")).toBe("image");
  expect(fileKind("application/pdf", "a")).toBe("pdf");
  expect(fileKind("application/octet-stream", "a.pdf")).toBe("pdf");
});

test("HTML, SVG and everything else has no preview", () => {
  expect(fileKind("image/svg+xml", "a.svg")).toBe("none");
  expect(fileKind("text/html", "a.txt")).toBe("none");
  expect(fileKind("text/plain", "page.html")).toBe("none");
  expect(fileKind("application/xhtml+xml", "a")).toBe("none");
  expect(fileKind("application/zip", "a.zip")).toBe("none");
  expect(fileKind("application/zip", "a.txt")).toBe("none");
  expect(fileKind("", "a.docx")).toBe("none");
  expect(fileKind("", "Makefile")).toBe("none");
});
