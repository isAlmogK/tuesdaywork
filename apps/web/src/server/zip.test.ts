import { strFromU8, unzipSync } from "fflate";
import { expect, test } from "vitest";
import { type ZipEntry, zipStream } from "./zip";

async function* list(entries: ZipEntry[]) { yield* entries; }
async function bytes(it: AsyncIterable<Uint8Array>) {
  const out: Uint8Array[] = [];
  for await (const c of it) out.push(c);
  return new Uint8Array(Buffer.concat(out));
}
const chunked = (parts: string[], onCancel?: () => void) => {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) { if (i < parts.length) c.enqueue(new TextEncoder().encode(parts[i++])); else c.close(); },
    cancel: onCancel,
  });
};
async function* words() { yield "[1"; yield ",2"; yield "]"; }

test("text, pieces of text and stored files all come back out of the zip", async () => {
  const zip = unzipSync(await bytes(zipStream(list([
    { path: "README.txt", body: "Hallo Zoë" },
    { path: "data/items.json", body: words() },
    { path: "files/Zürich/photo.bin", body: chunked(["ab", "", "cd"]) },
    { path: "docs/empty.md", body: "" },
  ]))));
  expect(Object.fromEntries(Object.entries(zip).map(([k, v]) => [k, strFromU8(v)]))).toEqual({
    "README.txt": "Hallo Zoë", "data/items.json": "[1,2]", "files/Zürich/photo.bin": "abcd", "docs/empty.md": "",
  });
});

test("an entry is only asked for once the ones before it were handed on", async () => {
  const asked: string[] = [];
  async function* lazy(): AsyncGenerator<ZipEntry> {
    for (const path of ["a.txt", "b.txt", "c.txt"]) { asked.push(path); yield { path, body: path }; }
  }
  const it = zipStream(lazy());
  await it.next();
  expect(asked).toEqual(["a.txt"]);
  await it.return(undefined);
});

test("stopping a download stops reading the file it was on", async () => {
  let cancelled = false;
  const it = zipStream(list([{ path: "big.bin", body: chunked(Array(100).fill("x".repeat(1000)), () => { cancelled = true; }) }]));
  await it.next();
  await it.next();
  await it.return(undefined);
  expect(cancelled).toBe(true);
});

test("a file that breaks halfway breaks the download, so nobody keeps a zip with a hole in it", async () => {
  const broken = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array([1])); }, pull(c) { c.error(new Error("storage went away")); } });
  await expect(bytes(zipStream(list([{ path: "a.bin", body: broken }])))).rejects.toThrow("storage went away");
});
