import type { ActionInfo } from "@tuesday/core";
import { TuesdayError } from "@tuesday/core/errors";
import { errorResponse, json, methodNotAllowed, unauthorized } from "./errors.ts";

export interface RestDeps<C> {
  /** Resolves the caller from the request (Bearer token), or null. */
  authenticate(request: Request): Promise<C | null>;
  /** Runs one action for the caller through runAction. */
  call(caller: C, name: string, input: unknown): Promise<unknown>;
  describe(): ActionInfo[];
}

const PREFIX = "/api/v1/actions";

/** Handles `GET /api/v1/actions` and `POST /api/v1/actions/{name}`. */
export function createRestHandler<C>(deps: RestDeps<C>): (request: Request) => Promise<Response> {
  return async (request) => {
    const path = new URL(request.url).pathname.replace(/\/+$/, "");
    if (path === PREFIX) {
      if (request.method !== "GET") return methodNotAllowed("GET");
      return json({ actions: deps.describe() });
    }
    if (!path.startsWith(`${PREFIX}/`)) return json({ error: { code: "not_found", message: `No route ${path}` } }, 404);
    if (request.method !== "POST") return methodNotAllowed("POST");
    const caller = await deps.authenticate(request);
    if (!caller) return unauthorized();
    const name = decodeURIComponent(path.slice(PREFIX.length + 1));
    let input: unknown;
    try {
      const text = await request.text();
      input = text.trim() ? JSON.parse(text) : {};
    } catch {
      return errorResponse(new TuesdayError("invalid", 'The request body must be JSON, for example {"itemId": "..."}'));
    }
    try {
      return json(await deps.call(caller, name, input));
    } catch (err) {
      return errorResponse(err);
    }
  };
}
