"use client";

import { usePathname } from "next/navigation";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";
import { isSitePath } from "@/lib/site-paths";

/** The marketing site is light only (spec L1); the app follows the person's choice. */
export function ThemeProvider(props: ComponentProps<typeof NextThemesProvider>) {
  const pathname = usePathname();
  return <NextThemesProvider {...props} forcedTheme={isSitePath(pathname) ? "light" : props.forcedTheme} />;
}
