"use client";

import { usePathname } from "next/navigation";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";
import { isSitePath } from "@/lib/site-paths";

/** A doc's print page: it becomes a PDF, on white. */
const PRINT_PATH = /^\/docs\/[^/]+\/print$/;

/** The marketing site is light only (spec L1), and so are print pages; the app follows the person's choice. */
export function ThemeProvider(props: ComponentProps<typeof NextThemesProvider>) {
  const pathname = usePathname();
  return <NextThemesProvider {...props} forcedTheme={isSitePath(pathname) || PRINT_PATH.test(pathname) ? "light" : props.forcedTheme} />;
}
