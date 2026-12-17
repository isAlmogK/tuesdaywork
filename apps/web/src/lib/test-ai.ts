import { TuesdayError, type AiProvider } from "@tuesday/core";

// A stand-in for Anthropic in end-to-end runs: lib/core.ts uses it instead of anthropicProvider only when TUESDAY_E2E=1.
// It answers the reply-label request (core's ai/prompts.ts replyLabelPrompt) by words in the reply and fails every other
// request, so My Work and the rest behave as they do without AI. Nothing leaves the machine.

/** Encrypts the team's stored AI key in end-to-end runs, where TUESDAY_SECRET_KEY stays unset. Not a secret. */
export const TEST_AI_SECRET = Buffer.alloc(32, 7).toString("base64");

/** The first words of the label request's system prompt. */
const LABEL_REQUEST = "You sort the replies a sales team gets to its cold emails.";
/** Where the reply starts in the label request's prompt: the reply comes last, after the email it answers. */
const REPLY_START = "The reply:\nSubject: ";
const REASON_LIMIT = 140;

type Label = "hot" | "interested" | "question" | "not_now" | "referral" | "not_interested" | "remove_me" | "out_of_office";

const words = (...phrases: string[]) => new RegExp(`\\b(${phrases.map((p) => p.replace(/ /g, "\\s+")).join("|")})\\b`, "i");

// In this order: a no or an away note wins over a word like "call" in the same reply.
const RULES: [RegExp, Label][] = [
  [words("out of office", "out of the office"), "out_of_office"],
  [words("remove me", "unsubscribe", "stop emailing"), "remove_me"],
  [words("not interested", "no thanks"), "not_interested"],
  [words("next quarter", "next month", "in march", "later"), "not_now"],
  [words("talk to", "reach out to"), "referral"],
  [words("pricing", "price", "demo", "call"), "hot"],
  [/\?/, "question"],
];

/** The label, reason (the reply's first sentence) and follow-up (always empty) the stand-in gives a reply's text. */
export function labelReply(text: string): { label: Label; reason: string; followUpOn: null } {
  const label = RULES.find(([re]) => re.test(text))?.[1] ?? "interested";
  const flat = text.replace(/\s+/g, " ").trim();
  const first = flat.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? flat;
  return { label, reason: first.slice(0, REASON_LIMIT), followUpOn: null };
}

/** The reply's text from the label request's prompt, without its subject line. */
function replyText(prompt: string): string | null {
  const at = prompt.lastIndexOf(REPLY_START);
  if (at < 0) return null;
  const rest = prompt.slice(at + REPLY_START.length);
  const lineEnd = rest.indexOf("\n");
  return lineEnd < 0 ? "" : rest.slice(lineEnd + 1);
}

export const testAi: AiProvider = {
  client() {
    return {
      async check() {},
      async json(req) {
        const text = req.system.startsWith(LABEL_REQUEST) ? replyText(req.prompt) : null;
        if (text === null) throw new TuesdayError("ai_failed", "The stand-in AI answers only the reply-label request");
        return req.schema.parse(labelReply(text));
      },
    };
  },
};
