// No imports: the web app's Client Components use this at runtime (@tuesday/core/file-kind).

/** How a file is shown. none: no preview, only a download. */
export type FileKind = "markdown" | "csv" | "text" | "image" | "pdf" | "none";

/** The most text read from a file; the rest is only in the download. */
export const MAX_TEXT_BYTES = 1024 * 1024;
/** The longest Markdown file that can be edited, the same as a doc's body. */
export const MAX_EDIT_CHARS = 200_000;

const IMAGE = /^image\/(png|jpeg|gif|webp|avif)$/;
/** HTML and SVG can carry scripts, so they are never shown. */
const UNSAFE_TYPE = /html|svg/;
const UNSAFE_NAME = /\.(x?html?|svg)$/i;
/** Types that say little, so the name decides. Windows sends a .csv as an Excel file. */
const VAGUE = new Set(["", "application/octet-stream", "text/plain", "application/vnd.ms-excel"]);
const TEXT_NAME = /\.(txt|text|log|json|jsonl|ya?ml|toml|ini|conf|xml|sql)$/i;
const TEXT_TYPE = /^(text\/.+|application\/(json|xml|x-?yaml|yaml|toml|sql|x-ndjson))$/;

/** The kind comes from the type, then the name: browsers often send no type for a .md file. */
export function fileKind(mime: string, name: string): FileKind {
  const type = mime.trim().toLowerCase();
  if (UNSAFE_TYPE.test(type) || UNSAFE_NAME.test(name)) return "none";
  if (IMAGE.test(type)) return "image";
  const vague = VAGUE.has(type);
  if (type === "application/pdf" || (vague && /\.pdf$/i.test(name))) return "pdf";
  if (/^text\/(x-)?markdown$/.test(type) || (vague && /\.(md|markdown)$/i.test(name))) return "markdown";
  if (/^text\/(csv|tab-separated-values)$/.test(type) || (vague && /\.(csv|tsv)$/i.test(name))) return "csv";
  return TEXT_TYPE.test(type) || (vague && TEXT_NAME.test(name)) ? "text" : "none";
}

export const isTextKind = (kind: FileKind) => kind === "markdown" || kind === "csv" || kind === "text";
