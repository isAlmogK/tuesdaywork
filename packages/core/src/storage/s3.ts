import { Readable } from "node:stream";
import {
  CopyObjectCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client, S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { type FileStorage, isStorageKey, type PresignGetOptions, type PresignPutOptions } from "./storage.ts";

export interface S3Options { endpoint?: string; bucket: string; region: string; accessKeyId: string; secretAccessKey: string }

const missing = (err: unknown) =>
  err instanceof S3ServiceException && (err.name === "NoSuchKey" || err.name === "NotFound" || err.$metadata?.httpStatusCode === 404);

/** Files in an S3-compatible bucket (Cloudflare R2, AWS S3, MinIO). Downloads and uploads can skip the app (presign). */
export class S3Storage implements FileStorage {
  readonly client: S3Client;

  constructor(readonly opts: S3Options, client?: S3Client) {
    this.client = client ?? new S3Client({
      region: opts.region,
      endpoint: opts.endpoint,
      forcePathStyle: Boolean(opts.endpoint),
      credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey },
      // R2 doesn't accept the SDK's default CRC32 checksum parameters (they would land on presigned URLs too).
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  private key(key: string): string {
    if (!isStorageKey(key)) throw new Error(`Invalid storage key: ${key}`);
    return key;
  }

  async put(key: string, body: ReadableStream<Uint8Array> | Uint8Array, size: number): Promise<void> {
    const Body = body instanceof Uint8Array ? body : Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]);
    await this.client.send(new PutObjectCommand({ Bucket: this.opts.bucket, Key: this.key(key), Body, ContentLength: size }));
  }

  async get(key: string): Promise<ReadableStream<Uint8Array> | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.opts.bucket, Key: this.key(key) }));
      return res.Body ? (res.Body.transformToWebStream() as ReadableStream<Uint8Array>) : null;
    } catch (err) {
      if (missing(err)) return null;
      throw err;
    }
  }

  async size(key: string): Promise<number | null> {
    try {
      const res = await this.client.send(new HeadObjectCommand({ Bucket: this.opts.bucket, Key: this.key(key) }));
      return res.ContentLength ?? null;
    } catch (err) {
      if (missing(err)) return null;
      throw err;
    }
  }

  async exists(key: string): Promise<boolean> {
    return (await this.size(key)) !== null;
  }

  async move(from: string, to: string): Promise<void> {
    await this.client.send(new CopyObjectCommand({ Bucket: this.opts.bucket, Key: this.key(to), CopySource: `${this.opts.bucket}/${this.key(from)}` }));
    await this.delete(from);
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.opts.bucket, Key: this.key(key) }));
  }

  presignPut(key: string, { size, contentType, expiresIn }: PresignPutOptions): Promise<string> {
    const cmd = new PutObjectCommand({ Bucket: this.opts.bucket, Key: this.key(key), ContentType: contentType, ContentLength: size });
    return getSignedUrl(this.client, cmd, { expiresIn, signableHeaders: new Set(["content-type", "content-length"]) });
  }

  presignGet(key: string, { contentType, contentDisposition, expiresIn }: PresignGetOptions): Promise<string> {
    const cmd = new GetObjectCommand({
      Bucket: this.opts.bucket, Key: this.key(key), ResponseContentType: contentType, ResponseContentDisposition: contentDisposition,
    });
    return getSignedUrl(this.client, cmd, { expiresIn });
  }
}
