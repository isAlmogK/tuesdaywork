import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Config { url: string; token: string }

export const defaultConfigDir = (env: NodeJS.ProcessEnv) => env.TUESDAY_CONFIG_DIR ?? join(homedir(), ".config", "tuesday");
export const configPath = (dir: string) => join(dir, "config.json");

/** Writes the config readable only by the current user (0600), since it holds a token. */
export async function saveConfig(dir: string, config: Config): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = configPath(dir);
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  await chmod(path, 0o600);
  return path;
}

/** TUESDAY_URL and TUESDAY_TOKEN override the saved config (handy for CI and agents). */
export async function loadConfig(dir: string, env: NodeJS.ProcessEnv): Promise<Config | null> {
  if (env.TUESDAY_URL && env.TUESDAY_TOKEN) return { url: env.TUESDAY_URL, token: env.TUESDAY_TOKEN };
  try {
    const parsed = JSON.parse(await readFile(configPath(dir), "utf8")) as Partial<Config>;
    return typeof parsed.url === "string" && typeof parsed.token === "string" ? { url: parsed.url, token: parsed.token } : null;
  } catch {
    return null;
  }
}
