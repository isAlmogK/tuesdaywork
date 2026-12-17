import type { CSSProperties } from "react";
import { labelColor } from "@/columns/shared/label-colors";

/** A form's accent as CSS variables: buttons questions use --form-accent(-on), and --ring is the focus ring token. */
export function accentVars(accent: string): CSSProperties {
  const c = labelColor(accent);
  return { "--form-accent": `var(--label-${c}-solid)`, "--form-accent-on": `var(--label-${c}-on)`, "--ring": `var(--label-${c}-solid)` } as CSSProperties;
}
