import type { Result } from "@/lib/result";

/** A Server Function call that rejects (offline, or a new version of the app is out) as an ordinary failure. */
export const reach = <T>(call: Promise<Result<T>>): Promise<Result<T>> =>
  call.catch(() => ({ ok: false, code: "unavailable", message: "Couldn't reach Tuesday. Check your connection and try again." }));
