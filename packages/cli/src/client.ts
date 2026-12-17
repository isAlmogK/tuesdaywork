import type { ActionInfo } from "@tuesday/core";
import { type ErrorCode, TuesdayError } from "@tuesday/core/errors";
import type { Config } from "./config.ts";
import { CliError } from "./errors.ts";

export interface RestClient {
  actions(): Promise<ActionInfo[]>;
  call(name: string, input: unknown): Promise<unknown>;
}

const CODES = new Set<string>(["not_found", "forbidden", "invalid", "conflict", "ai_key_missing", "ai_failed", "unavailable", "rate_limited", "plan_required"]);

/** Calls Tuesday's REST API. Action errors come back as TuesdayError, like an in-process call. */
export function createRestClient(config: Config, fetchFn: typeof fetch = fetch): RestClient {
  const base = config.url.replace(/\/+$/, "");
  const headers = {
    authorization: `Bearer ${config.token}`,
    "x-tuesday-client": "cli",
    "content-type": "application/json",
    accept: "application/json",
  };
  async function request(path: string, init: RequestInit): Promise<unknown> {
    const res = await fetchFn(`${base}${path}`, { ...init, headers });
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; details?: unknown } } | null;
    if (res.ok) return body;
    const error = body?.error;
    if (error?.code && CODES.has(error.code)) {
      throw new TuesdayError(error.code as ErrorCode, error.message ?? "Request failed", error.details ?? undefined);
    }
    const hint = res.status === 401 ? " Run: tuesday login --url <url> --token tue_..." : "";
    throw new CliError(`${res.status} ${error?.message ?? res.statusText}${hint}`);
  }
  return {
    actions: async () => ((await request("/api/v1/actions", { method: "GET" })) as { actions: ActionInfo[] }).actions,
    call: (name, input) => request(`/api/v1/actions/${encodeURIComponent(name)}`, { method: "POST", body: JSON.stringify(input ?? {}) }),
  };
}
