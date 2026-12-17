import { createHmac, timingSafeEqual } from "node:crypto";
import { incomingKey, isStorageKey } from "./storage.ts";

/** support: a screenshot for a support request, signed for the person sending it (no form token needed). */
export type UploadPurpose = "file" | "import" | "form" | "support";
export const UPLOAD_PURPOSES: readonly UploadPurpose[] = ["file", "import", "form", "support"];
/** What verifyUpload accepts unless told otherwise: everything but support, so a support token works only where asked for. */
export const BROWSER_UPLOAD_PURPOSES: readonly UploadPurpose[] = ["file", "import", "form"];
export interface UploadTarget { workspaceId?: string; folderId?: string; docId?: string; itemId?: string; columnId?: string; forUpdate?: boolean }

/** What a browser upload may become. Signed, so the finish step needs no table. */
export interface UploadClaims {
  /** The UUID in incoming/<id>; also the file id or import id once finished. */
  id: string;
  purpose: UploadPurpose;
  name: string;
  mime: string;
  size: number;
  /** file, import and support: who started it. support: accountId is null when the person has no team; userId is required. */
  accountId?: string | null;
  userId?: string;
  /** file: where files.create attaches it. */
  target?: UploadTarget;
  /** form: the form and its Files question. */
  formToken?: string;
  columnId?: string;
  /** Milliseconds since the epoch. */
  exp: number;
}

export const UPLOAD_TTL_MS = 10 * 60 * 1000;

const mac = (secret: string, body: string) => createHmac("sha256", `tuesday-upload:${secret}`).update(body).digest("base64url");

export function signUpload(secret: string, claims: UploadClaims): string {
  if (!secret) throw new Error("Upload tokens need BETTER_AUTH_SECRET");
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}

/**
 * The claims of a token this server signed that hasn't expired and is for one of the purposes in accept, else null.
 * accept defaults to file, import and form: a support token is refused unless the caller asks for it, and a caller
 * that asks only for support refuses the others.
 */
export function verifyUpload(secret: string, token: string, now = Date.now(), accept: readonly UploadPurpose[] = BROWSER_UPLOAD_PURPOSES): UploadClaims | null {
  if (!secret || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, sig] = parts;
  const want = Buffer.from(mac(secret, body));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  let claims: UploadClaims;
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as UploadClaims;
  } catch {
    return null;
  }
  if (typeof claims.exp !== "number" || claims.exp <= now) return null;
  if (typeof claims.id !== "string" || !isStorageKey(incomingKey(claims.id))) return null;
  if (typeof claims.size !== "number" || claims.size < 1) return null;
  if (!UPLOAD_PURPOSES.includes(claims.purpose) || !accept.includes(claims.purpose)) return null;
  if (claims.purpose === "support" && (typeof claims.userId !== "string" || claims.userId === "")) return null;
  return claims;
}
