import { fileKind } from "@tuesday/core/file-kind";

/**
 * The content type for showing a file inline, or null when it only downloads. Images and PDFs: HTML and SVG can carry
 * scripts, and text is shown by the app itself.
 */
export function inlineType(file: { mime: string; name: string }): string | null {
  const kind = fileKind(file.mime, file.name);
  if (kind === "pdf") return "application/pdf";
  return kind === "image" ? file.mime.trim().toLowerCase() : null;
}

/** RFC 6266: an ASCII fallback name plus the UTF-8 name (RFC 5987). */
export function contentDisposition(name: string, inline: boolean): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
