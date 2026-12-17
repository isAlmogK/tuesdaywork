import { resolveFilesDir } from "./files-dir.ts";
import { LocalDiskStorage } from "./local-disk.ts";
import { S3Storage } from "./s3.ts";
import type { FileStorage } from "./storage.ts";

/** STORAGE_DRIVER=local (default; TUESDAY_FILES_DIR) or s3 (S3_ENDPOINT, S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY). */
export function storageFromEnv(env: Record<string, string | undefined>): FileStorage {
  const driver = env.STORAGE_DRIVER?.trim() || "local";
  if (env.VERCEL && driver === "local") throw new Error("On Vercel, set STORAGE_DRIVER=s3: local disk doesn't keep files there");
  if (driver === "local") return new LocalDiskStorage(resolveFilesDir(env.TUESDAY_FILES_DIR));
  if (driver !== "s3") throw new Error(`STORAGE_DRIVER must be local or s3, not ${driver}`);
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
