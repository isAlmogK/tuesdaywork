import { randomUUID } from "node:crypto";
import { BlobNotFoundError } from "@vercel/blob";
import { expect, test, vi } from "vitest";
import { type BlobApi, BlobStorage } from "../src/storage/blob.ts";
import { fileKey, incomingKey } from "../src/storage/storage.ts";

const defaults = () => ({
  put: vi.fn(async () => ({})),
  get: vi.fn(async (): Promise<unknown> => null),
  head: vi.fn(async () => ({ size: 5 })),
  copy: vi.fn(async () => ({})),
  del: vi.fn(async () => undefined),
  list: vi.fn(async (): Promise<unknown> => ({ blobs: [], hasMore: false })),
  issueSignedToken: vi.fn(async (_options: unknown) => ({ delegationToken: "d", clientSigningToken: "c", validUntil: 0 })),
  presignUrl: vi.fn(async () => ({ presignedUrl: "https://vercel.com/api/blob/?signed=1" })),
});
type Fakes = ReturnType<typeof defaults>;

/** A BlobStorage over fake SDK functions; `over` replaces some of them. */
function fake(over: Partial<Record<keyof Fakes, unknown>> = {}) {
  const api = { ...defaults(), ...over } as Fakes;
  return { s: new BlobStorage(api as unknown as BlobApi), api };
}

test("put stores private bytes under the key and checks the stored size", async () => {
  const { s, api } = fake();
  const key = fileKey(randomUUID());
  await s.put(key, new TextEncoder().encode("hello"), 5);
  expect(api.put).toHaveBeenCalledWith(key, expect.any(Buffer), expect.objectContaining({ access: "private", addRandomSuffix: false, allowOverwrite: true }));
  expect(api.head).toHaveBeenCalledWith(key);
});

test("put deletes the blob and throws when the stored size is wrong", async () => {
  const { s, api } = fake({ head: vi.fn(async () => ({ size: 3 })) });
  const key = fileKey(randomUUID());
  await expect(s.put(key, new TextEncoder().encode("hello"), 5)).rejects.toThrow("expected 5");
  expect(api.del).toHaveBeenCalledWith(key);
});

test("put deletes the blob when the size can't be checked", async () => {
  const { s, api } = fake({ head: vi.fn(async () => { throw new Error("blob is down"); }) });
  const key = fileKey(randomUUID());
  await expect(s.put(key, new TextEncoder().encode("hello"), 5)).rejects.toThrow("blob is down");
  expect(api.del).toHaveBeenCalledWith(key);
});

test("get returns the stream, or null when nothing is stored", async () => {
  const stream = new ReadableStream<Uint8Array>();
  const key = fileKey(randomUUID());
  const found = fake({ get: vi.fn(async () => ({ statusCode: 200, stream })) });
  expect(await found.s.get(key)).toBe(stream);
  expect(found.api.get).toHaveBeenCalledWith(key, { access: "private" });
  expect(await fake().s.get(key)).toBeNull();
});

test("size and exists treat a missing blob as null, and throw other errors", async () => {
  const key = fileKey(randomUUID());
  const missing = fake({ head: vi.fn(async () => { throw new BlobNotFoundError(); }) });
  expect(await missing.s.size(key)).toBeNull();
  expect(await missing.s.exists(key)).toBe(false);
  expect(await fake({ head: vi.fn(async () => ({ size: 42 })) }).s.size(key)).toBe(42);
  await expect(fake({ head: vi.fn(async () => { throw new Error("boom"); }) }).s.size(key)).rejects.toThrow("boom");
});

test("move copies, then deletes the source", async () => {
  const { s, api } = fake();
  const from = incomingKey(randomUUID());
  const to = fileKey(randomUUID());
  await s.move(from, to);
  expect(api.copy).toHaveBeenCalledWith(from, to, expect.objectContaining({ access: "private", addRandomSuffix: false, allowOverwrite: true }));
  expect(api.del).toHaveBeenCalledWith(from);
});

test("move leaves the source when the copy fails", async () => {
  const { s, api } = fake({ copy: vi.fn(async () => { throw new BlobNotFoundError(); }) });
  await expect(s.move(incomingKey(randomUUID()), fileKey(randomUUID()))).rejects.toThrow();
  expect(api.del).not.toHaveBeenCalled();
});

test("presignPut signs one upload to one key, no larger than the file, until the link expires", async () => {
  const { s, api } = fake();
  const key = incomingKey(randomUUID());
  const before = Date.now();
  const url = await s.presignPut(key, { size: 1234, contentType: "image/png", expiresIn: 600 });
  expect(url).toBe("https://vercel.com/api/blob/?signed=1");
  const issued = api.issueSignedToken.mock.calls[0]![0] as { pathname: string; operations: string[]; validUntil: number; maximumSizeInBytes: number };
  expect(issued).toMatchObject({ pathname: key, operations: ["put"], maximumSizeInBytes: 1234 });
  expect(issued.validUntil).toBeGreaterThanOrEqual(before + 600_000);
  expect(api.presignUrl).toHaveBeenCalledWith(
    expect.objectContaining({ delegationToken: "d", clientSigningToken: "c" }),
    expect.objectContaining({ operation: "put", pathname: key, access: "private", maximumSizeInBytes: 1234, addRandomSuffix: false }),
  );
});

test("downloads go through the app: there is no presignGet", () => {
  expect((fake().s as { presignGet?: unknown }).presignGet).toBeUndefined();
});

test("sweepIncoming deletes only unfinished uploads older than the limit, page by page", async () => {
  const now = Date.parse("2026-12-19T12:00:00Z");
  const old = incomingKey(randomUUID());
  const fresh = incomingKey(randomUUID());
  const older = incomingKey(randomUUID());
  const at = (hoursAgo: number) => new Date(now - hoursAgo * 3_600_000);
  const list = vi.fn()
    .mockResolvedValueOnce({ blobs: [{ pathname: old, uploadedAt: at(30) }, { pathname: fresh, uploadedAt: at(2) }], hasMore: true, cursor: "next" })
    .mockResolvedValueOnce({ blobs: [{ pathname: older, uploadedAt: at(48) }, { pathname: "incoming/not-an-id", uploadedAt: at(48) }], hasMore: false });
  const { s, api } = fake({ list });
  await s.sweepIncoming(24 * 3_600_000, now);
  expect(list).toHaveBeenNthCalledWith(1, expect.objectContaining({ prefix: "incoming/" }));
  expect(list).toHaveBeenNthCalledWith(2, expect.objectContaining({ prefix: "incoming/", cursor: "next" }));
  expect(api.del).toHaveBeenCalledTimes(2);
  expect(api.del).toHaveBeenNthCalledWith(1, [old]);
  expect(api.del).toHaveBeenNthCalledWith(2, [older]);
});

test("a key that isn't a storage key is refused before the SDK is called", async () => {
  const { s, api } = fake();
  await expect(s.get("../etc/passwd")).rejects.toThrow("Invalid storage key");
  await expect(s.delete("files/not-an-id")).rejects.toThrow("Invalid storage key");
  await expect(s.presignPut("anything", { size: 1, contentType: "x/y", expiresIn: 60 })).rejects.toThrow("Invalid storage key");
  expect(api.get).not.toHaveBeenCalled();
  expect(api.del).not.toHaveBeenCalled();
  expect(api.issueSignedToken).not.toHaveBeenCalled();
});
