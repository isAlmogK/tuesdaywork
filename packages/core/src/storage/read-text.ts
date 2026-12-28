export interface StoredText {
  text: string;
  /** There was more than the limit; the text ends at its last whole character. */
  truncated: boolean;
  /** False for an older encoding: the text can be shown, but saving it would change its bytes. */
  utf8: boolean;
  /** The bytes start with a UTF-8 byte order mark, which the text leaves out. */
  bom: boolean;
}

/** Reads at most `limit` bytes as text, or null when they aren't text. */
export async function readText(stream: ReadableStream<Uint8Array>, limit: number): Promise<StoredText | null> {
  const bytes = new Uint8Array(limit);
  let size = 0;
  let truncated = false;
  const reader = stream.getReader();
  while (!truncated) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = limit - size;
    bytes.set(value.subarray(0, room), size);
    size += Math.min(value.byteLength, room);
    truncated = value.byteLength > room;
  }
  if (truncated) await reader.cancel();
  const read = bytes.subarray(0, size);

  const utf16 = read[0] === 0xff && read[1] === 0xfe ? "utf-16le" : read[0] === 0xfe && read[1] === 0xff ? "utf-16be" : null;
  if (utf16) return { text: new TextDecoder(utf16).decode(read), truncated, utf8: false, bom: false };
  if (read.includes(0)) return null;
  const bom = read[0] === 0xef && read[1] === 0xbb && read[2] === 0xbf;
  try {
    // stream: a character cut in half at the limit is left out instead of failing.
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(read, { stream: truncated }), truncated, utf8: true, bom };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(read), truncated, utf8: false, bom: false };
  }
}
