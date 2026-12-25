import { BlobNotFoundError, copy, del, get, head, issueSignedToken, list, presignUrl, put } from "@vercel/blob";
import { type FileStorage, isStorageKey, type PresignPutOptions } from "./storage.ts";

/** The @vercel/blob functions the driver calls. Tests pass fakes, the way S3Storage takes a client. */
export interface BlobApi {
  put: typeof put;
  get: typeof get;
  head: typeof head;
  copy: typeof copy;
  del: typeof del;
  list: typeof list;
  issueSignedToken: typeof issueSignedToken;
  presignUrl: typeof presignUrl;
}

const sdk: BlobApi = { put, get, head, copy, del, list, issueSignedToken, presignUrl };
const access = "private" as const;
// The download route sends the file's own type from the database; what the store records doesn't matter.
const write = { access, addRandomSuffix: false, allowOverwrite: true, contentType: "application/octet-stream" } as const;

/**
 * Files in a private Vercel Blob store. The SDK finds its own credentials: the OIDC token of a project connected to
 * the store (BLOB_STORE_ID), else BLOB_READ_WRITE_TOKEN. Uploads can skip the app (presignPut). Downloads stream
 * through it: a signed Blob address can't set the file's name or type, so there is no presignGet.
 */
export class BlobStorage implements FileStorage {
  constructor(private readonly api: BlobApi = sdk) {}

  private key(key: string): string {
    if (!isStorageKey(key)) throw new Error(`Invalid storage key: ${key}`);
    return key;
  }

  async put(key: string, body: ReadableStream<Uint8Array> | Uint8Array, size: number): Promise<void> {
    const pathname = this.key(key);
    await this.api.put(pathname, body instanceof Uint8Array ? Buffer.from(body.buffer, body.byteOffset, body.byteLength) : body, write);
    // Nothing may stay behind when put throws: a wrong size, or a size that can't be read, deletes what was stored.
    let stored: number | null;
    try {
      stored = await this.size(pathname);
    } catch (err) {
      await this.api.del(pathname).catch(() => undefined);
      throw err;
    }
    if (stored !== size) {
      await this.api.del(pathname);
      throw new Error(`Stored ${stored ?? 0} bytes under ${pathname}, expected ${size}`);
    }
  }

  async get(key: string): Promise<ReadableStream<Uint8Array> | null> {
    const found = await this.api.get(this.key(key), { access });
    return found?.stream ?? null;
  }

  async size(key: string): Promise<number | null> {
    try {
      return (await this.api.head(this.key(key))).size;
    } catch (err) {
      if (err instanceof BlobNotFoundError) return null;
      throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    return (await this.size(key)) !== null;
  }

  async move(from: string, to: string): Promise<void> {
    await this.api.copy(this.key(from), this.key(to), write);
    await this.api.del(from);
  }

  async delete(key: string): Promise<void> {
    await this.api.del(this.key(key));
  }

  /** A link the browser PUTs to: this key only, at most `size` bytes, until it expires. */
  async presignPut(key: string, { size, expiresIn }: PresignPutOptions): Promise<string> {
    const pathname = this.key(key);
    const validUntil = Date.now() + expiresIn * 1000;
    const token = await this.api.issueSignedToken({ pathname, operations: ["put"], validUntil, maximumSizeInBytes: size });
    const { presignedUrl } = await this.api.presignUrl(token, {
      operation: "put", pathname, access, validUntil, maximumSizeInBytes: size, addRandomSuffix: false, allowOverwrite: true,
    });
    return presignedUrl;
  }

  /** Deletes incoming/ blobs uploaded more than `maxAgeMs` ago (the hourly job calls it). */
  async sweepIncoming(maxAgeMs: number, now = Date.now()): Promise<void> {
    let cursor: string | undefined;
    do {
      const page = await this.api.list({ prefix: "incoming/", cursor });
      const old = page.blobs.filter((b) => isStorageKey(b.pathname) && now - b.uploadedAt.getTime() > maxAgeMs).map((b) => b.pathname);
      if (old.length > 0) await this.api.del(old);
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  }
}
