import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { DEFAULT_FILES_DIR, repoRoot, resolveFilesDir } from "../src/storage/files-dir.ts";
import { LocalDiskStorage } from "../src/storage/local-disk.ts";
import { fileKey, importKey, incomingKey, isStorageKey, readAll } from "../src/storage/storage.ts";

const storage = () => new LocalDiskStorage(mkdtempSync(join(tmpdir(), "tuesday-storage-")));
const text = (stream: ReadableStream<Uint8Array> | null) => (stream ? new Response(stream).text() : Promise.resolve(null));
const bytes = (s: string) => new TextEncoder().encode(s);

test("put, get and delete round-trip bytes and streams", async () => {
  const s = storage();
  const a = fileKey(randomUUID());
  await s.put(a, bytes("hello"), 5);
  expect(await text(await s.get(a))).toBe("hello");

  const b = importKey(randomUUID());
  await s.put(b, new Blob(["from a stream"]).stream(), 13);
  expect(await text(await s.get(b))).toBe("from a stream");

  await s.delete(a);
  expect(await s.get(a)).toBeNull();
  await s.delete(a); // a missing key is fine
});

test("exists says whether bytes are stored, without opening them", async () => {
  const s = storage();
  const key = fileKey(randomUUID());
  expect(await s.exists(key)).toBe(false);
  await s.put(key, bytes("x"), 1);
  expect(await s.exists(key)).toBe(true);
  await s.delete(key);
  expect(await s.exists(key)).toBe(false);
  await expect(s.exists("files/../x")).rejects.toThrow(/Invalid storage key/);
});

test("a size mismatch fails and leaves nothing behind", async () => {
  const s = storage();
  const key = fileKey(randomUUID());
  await expect(s.put(key, bytes("12345"), 3)).rejects.toThrow();
  await expect(s.put(key, bytes("12"), 3)).rejects.toThrow(/Expected 3 bytes/);
  expect(await s.get(key)).toBeNull();
});

test("keys are only files/{uuid} or imports/{uuid}", async () => {
  expect(isStorageKey(fileKey(randomUUID()))).toBe(true);
  expect(isStorageKey("files/../../etc/passwd")).toBe(false);
  expect(isStorageKey(`other/${randomUUID()}`)).toBe(false);
  await expect(storage().put("files/../x", bytes("x"), 1)).rejects.toThrow(/Invalid storage key/);
});

test("readAll refuses more than the limit", async () => {
  expect(new TextDecoder().decode(await readAll(new Blob(["abc"]).stream(), 3))).toBe("abc");
  await expect(readAll(new Blob(["abcd"]).stream(), 3)).rejects.toMatchObject({ code: "invalid" });
});

test("TUESDAY_FILES_DIR defaults to ./data/files at the repo root", () => {
  const root = repoRoot(new URL("../src", import.meta.url).pathname);
  expect(root).toBe(repoRoot(new URL("../../..", import.meta.url).pathname));
  expect(resolveFilesDir(undefined, new URL("../src", import.meta.url).pathname)).toBe(join(root, DEFAULT_FILES_DIR));
  expect(resolveFilesDir("  ", root)).toBe(join(root, "data/files"));
  expect(resolveFilesDir("/srv/tuesday-files", root)).toBe("/srv/tuesday-files");
  expect(resolveFilesDir("uploads", join(root, "apps/web"))).toBe(join(root, "uploads"));
});

test("size and move", async () => {
  const s = storage();
  const id = randomUUID();
  const from = incomingKey(id);
  const to = fileKey(id);
  expect(await s.size(from)).toBeNull();
  await s.put(from, bytes("hello"), 5);
  expect(await s.size(from)).toBe(5);
  await s.move(from, to);
  expect(await s.size(from)).toBeNull();
  expect(await text(await s.get(to))).toBe("hello");
  await expect(s.move(from, to)).rejects.toThrow();
});

test("incoming keys are storage keys", () => {
  const id = randomUUID();
  expect(incomingKey(id.toUpperCase())).toBe(`incoming/${id}`);
  expect(isStorageKey(incomingKey(id))).toBe(true);
  expect(isStorageKey(`incoming/../${id}`)).toBe(false);
});

test("sweepIncoming deletes only old incoming files", async () => {
  const s = storage();
  const old = incomingKey(randomUUID());
  const fresh = incomingKey(randomUUID());
  const kept = fileKey(randomUUID());
  for (const key of [old, fresh, kept]) await s.put(key, bytes("x"), 1);
  const past = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  await utimes(join(s.root, old), past, past);
  await utimes(join(s.root, kept), past, past);
  await s.sweepIncoming(24 * 60 * 60 * 1000);
  expect(await s.exists(old)).toBe(false);
  expect(await s.exists(fresh)).toBe(true);
  expect(await s.exists(kept)).toBe(true);
});
