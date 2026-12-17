import { postForAnswer, type WebhookDeps } from "../automations/webhook.ts";
import { invalid } from "../runtime/errors.ts";
import { cleanResult, LookupRefused, type LookupRequest, type LookupResult, MAX_LOOKUP_ANSWER_BYTES, NOT_FOUND } from "./types.ts";

/**
 * Asks the team's own URL who the sender is: the request is the LookupRequest as JSON, signed like a webhook
 * (X-Tuesday-Signature) and sent through the same guard (https, public addresses, no redirects, 10 seconds).
 * 200 with JSON in the result's shape is the answer; 404 or `found: false` means not known.
 */
export async function urlLookup(deps: WebhookDeps, source: { url: string; signingSecret: string }, req: LookupRequest): Promise<LookupResult> {
  const res = await postForAnswer(deps, { url: source.url, secret: source.signingSecret, body: req, maxBody: MAX_LOOKUP_ANSWER_BYTES });
  const host = new URL(source.url).hostname;
  if (res.status === 404) return NOT_FOUND;
  if (res.status === 401 || res.status === 403) throw new LookupRefused(`${host} refused the request (${res.status})`);
  if (res.status < 200 || res.status >= 300) throw invalid(`${host} answered ${res.status}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(res.body);
  } catch {
    throw invalid(`${host} didn't answer with JSON`);
  }
  return cleanResult(parsed);
}
