import { randomUUID } from "node:crypto";
import { CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { expect, test, vi } from "vitest";
import { storageFromEnv } from "../src/storage/from-env.ts";
import { LocalDiskStorage } from "../src/storage/local-disk.ts";
import { S3Storage } from "../src/storage/s3.ts";
import { fileKey, incomingKey } from "../src/storage/storage.ts";

const opts = { endpoint: "https://account.r2.cloudflarestorage.com", bucket: "tuesday-test", region: "auto", accessKeyId: "AKIDTEST", secretAccessKey: "secret-test" };
const notFound = (name: string) => new S3ServiceException({ name, $fault: "client", $metadata: { httpStatusCode: 404 }, message: name });

function fake(reply: (cmd: unknown) => unknown = () => ({})) {
  const sent: unknown[] = [];
  const client = { send: vi.fn(async (cmd: unknown) => { sent.push(cmd); return reply(cmd); }) } as unknown as S3Client;
  return { s: new S3Storage(opts, client), sent };
}

test("put sends the bytes with their length", async () => {
  const { s, sent } = fake();
  const key = fileKey(randomUUID());
  await s.put(key, new TextEncoder().encode("hello"), 5);
  const cmd = sent[0] as PutObjectCommand;
  expect(cmd).toBeInstanceOf(PutObjectCommand);
  expect(cmd.input).toMatchObject({ Bucket: "tuesday-test", Key: key, ContentLength: 5 });
});

test("get, size and exists treat a missing object as null", async () => {
  const { s } = fake((cmd) => {
    throw notFound(cmd instanceof HeadObjectCommand ? "NotFound" : "NoSuchKey");
  });
  const key = fileKey(randomUUID());
  expect(await s.get(key)).toBeNull();
  expect(await s.size(key)).toBeNull();
  expect(await s.exists(key)).toBe(false);
});

test("size reads ContentLength", async () => {
  const { s } = fake((cmd) => (cmd instanceof HeadObjectCommand ? { ContentLength: 42 } : {}));
  expect(await s.size(fileKey(randomUUID()))).toBe(42);
});

test("other errors are thrown", async () => {
  const { s } = fake(() => { throw new Error("boom"); });
  await expect(s.size(fileKey(randomUUID()))).rejects.toThrow("boom");
});

test("move copies, then deletes the source", async () => {
  const { s, sent } = fake();
  const id = randomUUID();
  await s.move(incomingKey(id), fileKey(id));
  expect(sent[0]).toBeInstanceOf(CopyObjectCommand);
  expect((sent[0] as CopyObjectCommand).input).toMatchObject({ Bucket: "tuesday-test", Key: fileKey(id), CopySource: `tuesday-test/${incomingKey(id)}` });
  expect(sent[1]).toBeInstanceOf(DeleteObjectCommand);
  expect((sent[1] as DeleteObjectCommand).input).toMatchObject({ Key: incomingKey(id) });
});

test("keys are checked", async () => {
  const { s } = fake();
  await expect(s.delete("files/../x")).rejects.toThrow(/Invalid storage key/);
});

test("presignPut signs the content type and length", async () => {
  const s = new S3Storage(opts);
  const url = new URL(await s.presignPut!(incomingKey(randomUUID()), { size: 10, contentType: "text/plain", expiresIn: 600 }));
  expect(url.host).toBe("account.r2.cloudflarestorage.com");
  expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
  expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-length");
  expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-type");
  const checksums = [...url.searchParams.keys()].filter((k) => /^x-amz-(sdk-)?checksum/i.test(k));
  expect(checksums).toEqual([]);
});

test("presignGet sets the response type and disposition", async () => {
  const s = new S3Storage(opts);
  const url = new URL(await s.presignGet!(fileKey(randomUUID()), { contentType: "image/png", contentDisposition: 'inline; filename="a.png"', expiresIn: 300 }));
  expect(url.searchParams.get("response-content-type")).toBe("image/png");
  expect(url.searchParams.get("response-content-disposition")).toBe('inline; filename="a.png"');
  expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
});

test("storageFromEnv picks a driver", () => {
  expect(storageFromEnv({})).toBeInstanceOf(LocalDiskStorage);
  expect(storageFromEnv({ STORAGE_DRIVER: "local" })).toBeInstanceOf(LocalDiskStorage);
  expect(storageFromEnv({ STORAGE_DRIVER: "s3", S3_ENDPOINT: opts.endpoint, S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" })).toBeInstanceOf(S3Storage);
  expect(() => storageFromEnv({ STORAGE_DRIVER: "s3", S3_BUCKET: "b" })).toThrow("STORAGE_DRIVER=s3 needs S3_ACCESS_KEY_ID");
  expect(() => storageFromEnv({ STORAGE_DRIVER: "blob" })).toThrow("STORAGE_DRIVER must be local or s3");
  const onVercel = "On Vercel, set STORAGE_DRIVER=s3: local disk doesn't keep files there";
  expect(() => storageFromEnv({ VERCEL: "1" })).toThrow(onVercel);
  expect(() => storageFromEnv({ VERCEL: "1", STORAGE_DRIVER: "local" })).toThrow(onVercel);
  expect(storageFromEnv({ VERCEL: "1", STORAGE_DRIVER: "s3", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" })).toBeInstanceOf(S3Storage);
});
