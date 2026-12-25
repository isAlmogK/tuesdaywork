import { invalid } from "../runtime/errors.ts";

export interface PresignPutOptions { size: number; contentType: string; expiresIn: number }
export interface PresignGetOptions { contentType: string; contentDisposition: string; expiresIn: number }

/**
 * Where uploaded bytes live. The app injects one (RunDeps.storage), the same way it injects AI. Keys come from
 * fileKey/importKey/incomingKey only: random ids, never user input.
 */
export interface FileStorage {
  /** Writes exactly `size` bytes under `key`, or throws and leaves nothing behind. */
  put(key: string, body: ReadableStream<Uint8Array> | Uint8Array, size: number): Promise<void>;
  /** The stored bytes, or null when nothing is stored under `key`. */
  get(key: string): Promise<ReadableStream<Uint8Array> | null>;
  /** Whether bytes are stored under `key`, without opening them (get opens a stream that must be read or cancelled). */
  exists(key: string): Promise<boolean>;
  /** The stored size in bytes, or null when nothing is stored under `key`. */
  size(key: string): Promise<number | null>;
  /** Moves the bytes from `from` to `to`. Throws when nothing is stored under `from`. */
  move(from: string, to: string): Promise<void>;
  /** Removes `key`. A missing key is not an error. */
  delete(key: string): Promise<void>;
  /** A URL the browser PUTs exactly `size` bytes to. Only drivers with their own upload endpoint (S3) have it. */
  presignPut?(key: string, opts: PresignPutOptions): Promise<string>;
  /** A short-lived URL the browser downloads from, with the given content type and disposition. S3 only. */
  presignGet?(key: string, opts: PresignGetOptions): Promise<string>;
  /** Deletes incoming/ bytes older than `maxAgeMs`: uploads that were never finished. Drivers whose store can't do it alone (local disk, Vercel Blob). */
  sweepIncoming?(maxAgeMs: number, now?: number): Promise<void>;
}

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const MAX_BASE64_UPLOAD_BYTES = 3 * 1024 * 1024;

const KEY = /^(files|imports|incoming)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const fileKey = (fileId: string) => `files/${fileId.toLowerCase()}`;
export const importKey = (jobId: string) => `imports/${jobId.toLowerCase()}`;
/** An upload the browser sent that isn't recorded yet. Unfinished ones are deleted after a day. */
export const incomingKey = (uploadId: string) => `incoming/${uploadId.toLowerCase()}`;
export const isStorageKey = (key: string) => KEY.test(key);

/** Reads a stored object into memory, refusing more than `limit` bytes. */
export async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw invalid(`The file is over ${Math.round(limit / 1024 / 1024)} MB`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}
