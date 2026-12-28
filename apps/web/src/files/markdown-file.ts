const FRONT_MATTER = /^---[ \t]*\r?\n(?=\S)([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** The settings block some Markdown files start with, between two --- lines. */
export function splitFrontMatter(md: string): { front: string | null; body: string } {
  const m = FRONT_MATTER.exec(md);
  return m ? { front: m[1]!, body: md.slice(m[0].length) } : { front: null, body: md };
}

/** For reading: front matter as a code block. As plain Markdown it would be one big heading. */
export function readable(md: string): string {
  const { front, body } = splitFrontMatter(md);
  return front === null ? md : `\`\`\`yaml\n${front}\n\`\`\`\n\n${body}`;
}

/** The edited text as the file should have it: its own line endings, and a line break at the end if it had one. */
export function forSaving(text: string, original: string): string {
  const whole = original.endsWith("\n") && !text.endsWith("\n") ? `${text}\n` : text;
  return original.includes("\r\n") ? whole.replace(/\r?\n/g, "\r\n") : whole;
}
