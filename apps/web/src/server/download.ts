// SVG can carry scripts, so it is never shown inline; everything else downloads as an attachment.
const INLINE_IMAGES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export const isInlineImage = (mime: string) => INLINE_IMAGES.has(mime.toLowerCase());

/** RFC 6266: an ASCII fallback name plus the UTF-8 name (RFC 5987). */
export function contentDisposition(name: string, inline: boolean): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
