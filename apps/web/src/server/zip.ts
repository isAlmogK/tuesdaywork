import { Zip, ZipDeflate, ZipPassThrough } from "fflate";

/** One file in a zip. Text is compressed; bytes are stored as they are (uploads are mostly images and PDFs already). */
export interface ZipEntry { path: string; body: string | AsyncIterable<string> | ReadableStream<Uint8Array> }

async function* bytesOf(stream: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) { ended = true; return; }
      yield value;
    }
  } finally {
    // Stopped early: the storage connection is let go.
    if (!ended) await reader.cancel().catch(() => undefined);
  }
}

async function* encoded(body: string | AsyncIterable<string>): AsyncGenerator<Uint8Array> {
  const encoder = new TextEncoder();
  if (typeof body === "string") yield encoder.encode(body);
  else for await (const part of body) yield encoder.encode(part);
}

/**
 * A zip, written as it is read: one entry at a time and nothing kept, so its size doesn't matter to memory. An entry that
 * fails throws, which breaks the download off instead of ending it as if it were whole. fflate writes no zip64, so a
 * zip must stay under 4 GB and 65,535 entries.
 */
export async function* zipStream(entries: AsyncIterable<ZipEntry>): AsyncGenerator<Uint8Array> {
  let ready: Uint8Array[] = [];
  let failed: Error | null = null;
  const zip = new Zip((err, chunk) => {
    if (err) failed = err;
    else if (chunk.length) ready.push(chunk);
  });
  const take = () => {
    if (failed) throw failed;
    const out = ready;
    ready = [];
    return out;
  };
  for await (const { path, body } of entries) {
    const stored = body instanceof ReadableStream;
    const file = stored ? new ZipPassThrough(path) : new ZipDeflate(path, { level: 6 });
    zip.add(file);
    for await (const chunk of stored ? bytesOf(body) : encoded(body)) {
      if (chunk.length) file.push(chunk);
      yield* take();
    }
    file.push(new Uint8Array(0), true);
    yield* take();
  }
  zip.end();
  yield* take();
}

/** The zip as a response body. Closing the download stops the reads behind it. */
export function toStream(chunks: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() { await chunks.return(undefined); },
  });
}
