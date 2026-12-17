import { notFound } from "next/navigation";

/** Awaits an action call. A missing or foreign id (not_found) or a malformed id (invalid) shows the not-found page. */
export async function orNotFound<T>(promise: Promise<T>): Promise<T> {
  try {
    return await promise;
  } catch (err) {
    const code = err instanceof Error ? (err as { code?: unknown }).code : undefined;
    if (code === "not_found" || code === "invalid") notFound();
    throw err;
  }
}
