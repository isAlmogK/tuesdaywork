import { expect, test } from "vitest";
import { parseStart } from "./uploads";

test("parseStart reads a file upload with its target", () => {
  expect(parseStart({ purpose: "file", name: " a.pdf ", mime: "application/pdf", size: 10, target: { itemId: "i1", columnId: "c1", bogus: 1 } }))
    .toEqual({ ok: true, start: { purpose: "file", name: "a.pdf", mime: "application/pdf", size: 10, target: { itemId: "i1", columnId: "c1" } } });
});

test("parseStart keeps forUpdate only when it is true", () => {
  expect(parseStart({ purpose: "file", name: "a.png", mime: "image/png", size: 3, target: { itemId: "i1", forUpdate: true } }))
    .toMatchObject({ ok: true, start: { target: { itemId: "i1", forUpdate: true } } });
  expect(parseStart({ purpose: "file", name: "a.png", mime: "image/png", size: 3, target: { itemId: "i1", forUpdate: "yes" } }))
    .toEqual({ ok: true, start: { purpose: "file", name: "a.png", mime: "image/png", size: 3, target: { itemId: "i1" } } });
});

test("parseStart reads import and form uploads", () => {
  expect(parseStart({ purpose: "import", name: "b.csv", mime: "text/csv", size: 3 })).toMatchObject({ ok: true, start: { purpose: "import" } });
  expect(parseStart({ purpose: "form", name: "", mime: "", size: 3, formToken: "tok", columnId: "c1" }))
    .toEqual({ ok: true, start: { purpose: "form", name: "file", mime: "", size: 3, formToken: "tok", columnId: "c1" } });
});

test("parseStart reads a support screenshot, which carries nothing else", () => {
  expect(parseStart({ purpose: "support", name: "shot.png", mime: "image/png", size: 3, formToken: "tok", target: { itemId: "i1" } }))
    .toEqual({ ok: true, start: { purpose: "support", name: "shot.png", mime: "image/png", size: 3 } });
});

test("parseStart refuses bad input", () => {
  expect(parseStart(null)).toMatchObject({ ok: false, code: "invalid" });
  expect(parseStart({ purpose: "other", size: 1 })).toMatchObject({ ok: false });
  expect(parseStart({ purpose: "file", name: "a", mime: "", size: 0 })).toMatchObject({ ok: false, message: "The file is empty" });
  expect(parseStart({ purpose: "file", name: "a", mime: "", size: 1.5 })).toMatchObject({ ok: false });
  expect(parseStart({ purpose: "form", name: "a", mime: "", size: 1 })).toMatchObject({ ok: false, message: "Pass formToken and columnId" });
});
