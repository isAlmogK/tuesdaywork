// CSV text for exports: comma-separated, UTF-8 with a byte-order mark (Excel reads accents right), CRLF line ends.

/** Text a spreadsheet would run as a formula when the file is opened (also after apostrophes this export added). */
const FORMULA_START = /^'*[=+\-@\t]/;
/** Numbers and phone numbers start with + or - and are safe as they are. */
const PLAIN_NUMBER = /^[+-][\d\s().-]*$/;

/**
 * The same further into the text, after a `;` or a line break: a spreadsheet that separates cells with `;` (many European
 * locales) splits there and ignores the quotes. "- " is left alone, as it starts a line of a list.
 */
const INNER_START = /^'*(?:[=+@]|-(?!\s))/;

const eachPart = (text: string, change: (part: string, start: RegExp) => string) =>
  text.split(/([;\r\n])/).map((part, i) => (i % 2 ? part : change(part, i === 0 ? FORMULA_START : INNER_START))).join("");

/** The text with an apostrophe wherever a spreadsheet would start running it as a formula. plainText (import) takes them off. */
export function safeText(text: string): string {
  return eachPart(text, (part, start) => (start.test(part) && !PLAIN_NUMBER.test(part) ? `'${part}` : part));
}

/** Undoes safeText. */
export function plainText(text: string): string {
  return eachPart(text, (part, start) => (part.startsWith("'") && start.test(part) ? part.slice(1) : part));
}

export function csvCell(text: string): string {
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Every row padded to the widest one, so a reader that judges the file by its first line sees commas. */
export function csvText(rows: string[][]): string {
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const line = (row: string[]) => Array.from({ length: width }, (_, i) => csvCell(safeText(row[i] ?? ""))).join(",");
  return `\ufeff${rows.map((r) => `${line(r)}\r\n`).join("")}`;
}
