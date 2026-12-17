import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function CellText({ children, className, align = "left", title }: { children?: ReactNode; className?: string; align?: "left" | "right"; title?: string }) {
  return (
    <div className={cn("flex h-full w-full min-w-0 items-center px-cell", align === "right" && "justify-end")} title={title}>
      <span className={cn("truncate text-sm", className)}>{children}</span>
    </div>
  );
}
