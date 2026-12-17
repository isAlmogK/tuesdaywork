import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { invalid } from "../runtime/errors.ts";

function keyFrom(secret: string): Buffer {
  const key = Buffer.from(secret, "base64");
  if (key.length !== 32) throw invalid("TUESDAY_SECRET_KEY must be 32 bytes, base64 (openssl rand -base64 32)");
  return key;
}

/** AES-256-GCM. Output: base64 of iv (12) | tag (16) | ciphertext. */
export function encryptSecret(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

export function decryptSecret(blob: string, secret: string): string {
  const raw = Buffer.from(blob, "base64");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}
