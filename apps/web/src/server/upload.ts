import type { Failure } from "@/lib/result";

type UploadRequest = Pick<Request, "headers" | "formData"> & Partial<Pick<Request, "body">>;

/** The body, cut off with an error once more than `limit` bytes have arrived. `exceeded()` says whether it was. */
function capped(body: ReadableStream<Uint8Array>, limit: number) {
  let size = 0;
  let over = false;
  const stream = body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > limit) {
        over = true;
        controller.error(new Error("Upload too large"));
      } else controller.enqueue(chunk);
    },
  }));
  return { stream, exceeded: () => over };
}

/**
 * A multipart body as FormData. A body that says it is over `limit` is refused before it is read, and a body
 * without Content-Length (or one that lies) is cut off as soon as it passes the limit.
 */
export async function readFormData(request: UploadRequest, limit: number, failures: { tooBig: Failure; unreadable: Failure }): Promise<{ ok: true; form: FormData } | Failure> {
  if (Number(request.headers.get("content-length") ?? "0") > limit) return failures.tooBig;
  let exceeded = () => false;
  try {
    if (request.body) {
      const body = capped(request.body, limit);
      exceeded = body.exceeded;
      const contentType = request.headers.get("content-type");
      return { ok: true, form: await new Response(body.stream, { headers: contentType ? { "content-type": contentType } : {} }).formData() };
    }
    return { ok: true, form: await request.formData() };
  } catch {
    return exceeded() ? failures.tooBig : failures.unreadable;
  }
}
