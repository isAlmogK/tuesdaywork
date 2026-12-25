import { BlobStorage } from "./blob.ts";
import { resolveFilesDir } from "./files-dir.ts";
import { LocalDiskStorage } from "./local-disk.ts";
import { S3Storage } from "./s3.ts";
import type { FileStorage } from "./storage.ts";

/**
 * STORAGE_DRIVER=local (default; TUESDAY_FILES_DIR), s3 (S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID,
 * S3_SECRET_ACCESS_KEY) or blob (a private Vercel Blob store). Unset on Vercel with a Blob store connected: blob.
 */
export function storageFromEnv(env: Record<string, string | undefined>): FileStorage {
  const blobStore = Boolean(env.BLOB_STORE_ID?.trim() || env.BLOB_READ_WRITE_TOKEN?.trim());
  const driver = env.STORAGE_DRIVER?.trim() || (env.VERCEL && blobStore ? "blob" : "local");
  if (driver === "blob") {
    if (!blobStore) throw new Error("STORAGE_DRIVER=blob needs a connected Blob store (BLOB_STORE_ID) or BLOB_READ_WRITE_TOKEN");
    return new BlobStorage();
  }
  if (env.VERCEL && driver === "local") throw new Error("On Vercel, connect a Blob store or set STORAGE_DRIVER=s3: local disk doesn't keep files there");
  if (driver === "local") return new LocalDiskStorage(resolveFilesDir(env.TUESDAY_FILES_DIR));
  if (driver !== "s3") throw new Error(`STORAGE_DRIVER must be local, s3 or blob, not ${driver}`);
  const need = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`STORAGE_DRIVER=s3 needs ${name}`);
    return value;
  };
  return new S3Storage({
    endpoint: env.S3_ENDPOINT?.trim() || undefined,
    bucket: need("S3_BUCKET"),
    region: env.S3_REGION?.trim() || "auto",
    accessKeyId: need("S3_ACCESS_KEY_ID"),
    secretAccessKey: need("S3_SECRET_ACCESS_KEY"),
  });
}
