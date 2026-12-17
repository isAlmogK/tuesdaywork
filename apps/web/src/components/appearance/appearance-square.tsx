import { accentColor } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { iconFor } from "./icons";

/** A workspace or board icon in its colour, with no tinted square behind it (DESIGN.md: icons). */
export function AppearanceSquare({ icon, color, size = "sm" }: { icon: string; color: string; size?: "sm" | "md" }) {
  const Icon = iconFor(icon);
  return (
    <span
      className={cn("flex shrink-0 items-center justify-center", size === "sm" ? "size-5 [&_svg]:size-4" : "size-7 [&_svg]:size-5")}
      style={{ color: accentColor(color) }}
    >
      <Icon aria-hidden />
    </span>
  );
}
