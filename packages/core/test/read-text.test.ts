import { expect, test } from "vitest";
import { readText } from "../src/storage/read-text.ts";

const stream = (...chunks: Uint8Array[]) => new ReadableStream<Uint8Array>({
  start(c) {
    for (const chunk of chunks) c.enqueue(chunk);
    c.close();
  },
});
const utf8 = (s: string) => new TextEncoder().encode(s);

test("UTF-8, in several chunks and with a byte order mark", async () => {
  const bytes = utf8("# Café ✓\n");
  expect(await readText(stream(bytes.slice(0, 6), bytes.slice(6)), 100)).toEqual({ text: "# Café ✓\n", truncated: false, utf8: true, bom: false });
  expect(await readText(stream(new Uint8Array([0xef, 0xbb, 0xbf, 0x61])), 100)).toEqual({ text: "a", truncated: false, utf8: true, bom: true });
  expect(await readText(stream(), 100)).toEqual({ text: "", truncated: false, utf8: true, bom: false });
});

test("text over the limit is cut at a whole character", async () => {
  expect(await readText(stream(utf8("ab✓cd")), 4)).toEqual({ text: "ab", truncated: true, utf8: true, bom: false });
  expect(await readText(stream(utf8("abcd")), 4)).toEqual({ text: "abcd", truncated: false, utf8: true, bom: false });
});

test("older encodings are read but aren't UTF-8", async () => {
  expect(await readText(stream(new Uint8Array([0x63, 0x61, 0x66, 0xe9])), 100)).toEqual({ text: "café", truncated: false, utf8: false, bom: false });
  expect(await readText(stream(new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0])), 100)).toEqual({ text: "hi", truncated: false, utf8: false, bom: false });
});

test("bytes that aren't text give null", async () => {
  expect(await readText(stream(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 1])), 100)).toBeNull();
});
