import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";

export const DEFAULT_FILES_DIR = "./data/files";

/** The monorepo root: the nearest folder at or above `from` that has pnpm-workspace.yaml, else `from` itself. */
export function repoRoot(from = process.cwd()): string {
  let dir = resolve(from);
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(from);
    dir = up;
  }
}

/**
 * TUESDAY_FILES_DIR, default ./data/files. A relative path is resolved against the repo root, so the web app (which
 * runs in apps/web) and scripts at the root share one folder.
 */
export function resolveFilesDir(value: string | undefined, from = process.cwd()): string {
  const dir = value?.trim() || DEFAULT_FILES_DIR;
  return isAbsolute(dir) ? dir : resolve(repoRoot(from), dir);
}
