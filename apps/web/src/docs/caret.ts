// Styles that decide where text wraps and how tall a line is, copied onto the mirror.
const COPIED = [
  "boxSizing", "width", "height", "overflowX", "overflowY",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "fontStyle", "fontVariant", "fontWeight", "fontStretch", "fontSize", "fontSizeAdjust", "lineHeight", "fontFamily",
  "textAlign", "textTransform", "textIndent", "textDecoration", "letterSpacing", "wordSpacing", "tabSize", "direction",
] as const;

/**
 * Where the caret would be at `index` in a textarea: pixels from the textarea's top-left corner, after its scroll.
 * Measured with a hidden mirror div that copies the textarea's styles and text.
 */
export function caretRect(textarea: HTMLTextAreaElement, index: number): { top: number; left: number; height: number } {
  const style = getComputedStyle(textarea);
  const mirror = document.createElement("div");
  for (const prop of COPIED) mirror.style[prop] = style[prop];
  Object.assign(mirror.style, {
    position: "absolute", visibility: "hidden", top: "0", left: "-9999px", overflow: "hidden",
    whiteSpace: "pre-wrap", overflowWrap: "break-word",
  });
  mirror.textContent = textarea.value.slice(0, index);
  const marker = document.createElement("span");
  marker.textContent = textarea.value.slice(index) || ".";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const lineHeight = parseFloat(style.lineHeight);
  const rect = {
    top: marker.offsetTop + parseFloat(style.borderTopWidth) - textarea.scrollTop,
    left: marker.offsetLeft + parseFloat(style.borderLeftWidth) - textarea.scrollLeft,
    height: Number.isFinite(lineHeight) ? lineHeight : parseFloat(style.fontSize) * 1.2,
  };
  mirror.remove();
  return rect;
}

/** Where a picker `width` × `height` goes under an anchor (in pane pixels), kept inside a pane `bounds` big. */
export function placeBelow(
  anchor: { top: number; left: number; height: number },
  size: { width: number; height: number },
  bounds: { width: number; height: number },
  gap = 4,
): { top: number; left: number } {
  const left = Math.max(gap, Math.min(anchor.left, bounds.width - size.width - gap));
  const below = anchor.top + anchor.height + gap;
  const above = anchor.top - size.height - gap;
  const top = below + size.height <= bounds.height || above < 0 ? below : above;
  return { top, left };
}
