// No imports: the web app's Client Components use this at runtime (@tuesday/core/email-text).

/**
 * What was written, and the quoted email under it: from an "On … wrote:" line (Gmail wraps it over two lines), or
 * from the first ">" line, when everything after it is quoted. A quote in the middle of a message stays in the text.
 */
export function splitQuoted(body: string): { text: string; quoted: string } {
  const lines = body.split("\n");
  const ends = (line: string | undefined) => (line ?? "").trimEnd().endsWith("wrote:");
  const allQuoted = (from: number) => {
    const rest = lines.slice(from);
    return rest.some((l) => l.startsWith(">")) && rest.every((l) => l.trim() === "" || l.startsWith(">"));
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const header = line.startsWith("On ") && (ends(line) || ends(lines[i + 1]));
    const quoteStart = header ? (ends(line) ? i + 1 : i + 2) : i;
    if ((header || line.startsWith(">")) && allQuoted(quoteStart)) {
      return { text: lines.slice(0, i).join("\n").trimEnd(), quoted: lines.slice(i).join("\n").trim() };
    }
  }
  return { text: body.trimEnd(), quoted: "" };
}

/** The message as written: the quoted email under it and the signature (from a "-- " line) left out. */
export function quotedTextRemoved(body: string): string {
  const { text } = splitQuoted(body.replace(/\r\n/g, "\n"));
  const lines = text.split("\n");
  const signature = lines.findIndex((l) => l.trimEnd() === "--");
  return (signature === -1 ? lines : lines.slice(0, signature)).join("\n").trim();
}

export const SNIPPET_LENGTH = 160;

/** A received message on one line: what was written, its spaces collapsed, at most 160 characters. */
export const replySnippet = (body: string) => quotedTextRemoved(body).replace(/\s+/g, " ").trim().slice(0, SNIPPET_LENGTH);
