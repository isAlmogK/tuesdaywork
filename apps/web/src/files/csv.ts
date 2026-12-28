const SEPARATORS = [",", ";", "\t"];

/** The separator used most in the first line, outside quotes. */
function separatorOf(text: string): string {
  const counts = SEPARATORS.map(() => 0);
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (c === "\n" && !quoted) break;
    else if (!quoted && SEPARATORS.includes(c)) counts[SEPARATORS.indexOf(c)]!++;
  }
  return SEPARATORS[counts.indexOf(Math.max(...counts))]!;
}

/** The first `maxRows` rows of a CSV or TSV, all equally long. Blank lines are left out. */
export function parseCsv(text: string, maxRows: number): { rows: string[][]; more: boolean } {
  const separator = separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let more = false;

  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0] !== "") {
      if (rows.length === maxRows) more = true;
      else rows.push(row);
    }
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length && !more; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === separator) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += c;
  }
  if (!more) endRow();

  const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
  return { rows: rows.map((r) => (r.length < width ? [...r, ...Array<string>(width - r.length).fill("")] : r)), more };
}
