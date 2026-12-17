import { MailboxRefused, MAX_UPLOAD_BYTES, type MailAddress, type MailboxApi, type MailCredentials, type MailEnvelope, type MailFull, type MailReader } from "@tuesday/core";
import { ImapFlow, type FetchMessageObject, type MailboxObject } from "imapflow";
import { simpleParser, type ParsedMail } from "mailparser";
import nodemailer, { type Transporter } from "nodemailer";

// Google's hosts, fixed: no setting or input changes where a mailbox's password is sent.
const IMAP = { host: "imap.gmail.com", port: 993, secure: true } as const;
const SMTP = { host: "smtp.gmail.com", port: 465, secure: true } as const;
const TIMEOUT_MS = 20_000;
const NO_ALL_MAIL = 'Tuesday can\'t see All Mail in this mailbox. In Gmail, open Settings → Labels and tick "Show in IMAP" for All Mail.';

/** Google's refusal, as something the admin can act on. */
export function refusalText(raw: string): string {
  if (/application-specific password/i.test(raw)) return "Google wants an app password here, not the account's own password. Create one at myaccount.google.com/apppasswords.";
  if (/invalid credentials|username and password not accepted/i.test(raw)) return "Google didn't accept that address and app password. Check both, and that IMAP is on for the account.";
  return raw.trim() || "Google refused the sign-in.";
}

/** Gmail's search for mail from or to one address. The address is stripped to address characters first. */
export function gmailSearch(address: string): string {
  const clean = address.replace(/[^a-z0-9.@_+-]/gi, "");
  return `from:${clean} OR to:${clean} OR cc:${clean}`;
}

/** Google's thread id (X-GM-THRID, a number), or null for one toEnvelope made up for a message Google gave none. */
export function gmailThreadId(threadId: string): string | null {
  return /^\d+$/.test(threadId) ? threadId : null;
}

/** An Auto-Submitted header other than "no", or X-Autoreply: an out-of-office or another machine's answer. */
export function isAutoReply(headers: Map<string, unknown>): boolean {
  const auto = headers.get("auto-submitted");
  const value = typeof auto === "string" ? auto : auto && typeof auto === "object" && "value" in auto ? String((auto as { value: unknown }).value) : "";
  if (value.trim() && value.trim().toLowerCase() !== "no") return true;
  return headers.has("x-autoreply");
}

/** Postgres stores no NUL character in text or JSON, and a sender can put one in any header or body: one such message must not stop the mailbox's check. */
const clean = (s: string): string => s.replaceAll("\u0000", "");

export function toMailFull(envelope: MailEnvelope, parsed: ParsedMail): MailFull {
  const references = parsed.references === undefined ? [] : Array.isArray(parsed.references) ? parsed.references : [parsed.references];
  return {
    ...envelope,
    inReplyTo: parsed.inReplyTo === undefined ? null : clean(parsed.inReplyTo),
    references: references.map(clean),
    // mailparser turns an HTML-only message into text. The HTML itself is never kept.
    text: clean(parsed.text ?? "").replace(/\r\n/g, "\n").trim(),
    autoReply: isAutoReply(parsed.headers),
    // Images embedded in the HTML (a signature's logo) aren't attachments anyone sent.
    attachments: parsed.attachments.filter((a) => !a.related).map((a) => ({
      name: clean(a.filename ?? "") || "attachment", mime: clean(a.contentType ?? "") || "application/octet-stream", size: a.size,
      content: a.size > MAX_UPLOAD_BYTES ? null : new Uint8Array(a.content),
    })),
  };
}

const addresses = (list: { name?: string; address?: string }[] | undefined): MailAddress[] =>
  (list ?? []).map((a) => ({ address: clean(a.address ?? ""), name: clean(a.name ?? "") })).filter((a) => a.address);

/** The message's own date. imapflow leaves a Date header it can't read as text: then it is when Google received the message. */
function sentAt(msg: Pick<FetchMessageObject, "envelope" | "internalDate">): string {
  for (const value of [msg.envelope?.date, msg.internalDate]) {
    const time = value === undefined ? Number.NaN : new Date(value).getTime();
    if (!Number.isNaN(time)) return new Date(time).toISOString();
  }
  return new Date().toISOString();
}

export function toEnvelope(msg: Pick<FetchMessageObject, "uid" | "envelope" | "internalDate" | "threadId">, uidValidity: string): MailEnvelope {
  const e = msg.envelope;
  return {
    uid: msg.uid,
    threadId: msg.threadId ?? `uid-${uidValidity}-${msg.uid}`,
    // Every message needs an id to be stored once: one without a Message-ID gets a stable made-up one.
    messageId: clean(e?.messageId ?? "") || `<no-id-${uidValidity}-${msg.uid}@tuesday.invalid>`,
    from: addresses(e?.from)[0] ?? null, to: addresses(e?.to), cc: addresses(e?.cc), subject: clean(e?.subject ?? ""),
    date: sentAt(msg),
  };
}

const LIST = { uid: true, envelope: true, threadId: true, internalDate: true } as const;

function reader(client: ImapFlow, opened: MailboxObject): MailReader {
  const uidValidity = String(opened.uidValidity);
  const envelopes = async (uids: number[]): Promise<MailEnvelope[]> => {
    const out: MailEnvelope[] = [];
    if (uids.length === 0) return out;
    for await (const msg of client.fetch(uids, LIST, { uid: true })) out.push(toEnvelope(msg, uidValidity));
    return out;
  };
  return {
    async state() {
      return { uidValidity, uidNext: opened.uidNext };
    },
    async list(afterUid, limit) {
      // IMAP's "n:*" always includes the newest message, even when its UID is below n: filter again.
      const found = (await client.search({ uid: `${afterUid + 1}:*` }, { uid: true })) || [];
      const uids = found.filter((uid) => uid > afterUid).sort((a, b) => a - b).slice(0, limit);
      return (await envelopes(uids)).sort((a, b) => a.uid - b.uid);
    },
    async search(address, limit) {
      const found = (await client.search({ gmraw: gmailSearch(address) }, { uid: true })) || [];
      const uids = found.sort((a, b) => b - a).slice(0, limit);
      return (await envelopes(uids)).sort((a, b) => b.uid - a.uid);
    },
    async recent(since, limit) {
      const found = (await client.search({ since }, { uid: true })) || [];
      const uids = found.sort((a, b) => b - a).slice(0, limit);
      return (await envelopes(uids)).sort((a, b) => b.uid - a.uid);
    },
    async thread(threadId, limit) {
      const id = gmailThreadId(threadId);
      if (!id) return [];
      // imapflow sends threadId as X-GM-THRID on Gmail, which has no OBJECTID. Envelopes go through toEnvelope, which reads an unparsable Date.
      const found = (await client.search({ threadId: id }, { uid: true })) || [];
      const uids = found.sort((a, b) => a - b).slice(-limit);
      return (await envelopes(uids)).sort((a, b) => a.uid - b.uid);
    },
    async fetch(uid) {
      const msg = await client.fetchOne(String(uid), { ...LIST, source: true }, { uid: true });
      if (!msg || !msg.source) return null;
      try {
        return toMailFull(toEnvelope(msg, uidValidity), await simpleParser(msg.source));
      } catch {
        return null;
      }
    },
    async close() {
      await client.logout().catch(() => {});
    },
  };
}

// imapflow puts the server's words in responseText, or in response once it has turned the response into text.
const refusedImap = (err: unknown): MailboxRefused | null => {
  const e = err as { authenticationFailed?: boolean; responseText?: unknown; response?: unknown };
  if (!e?.authenticationFailed) return null;
  const raw = [e.responseText, e.response].find((text): text is string => typeof text === "string" && text.trim() !== "") ?? "";
  return new MailboxRefused(refusalText(raw));
};

async function smtp<T>(creds: MailCredentials, use: (transport: Transporter) => Promise<T>): Promise<T> {
  const transport = nodemailer.createTransport({ ...SMTP, auth: { user: creds.address, pass: creds.password }, connectionTimeout: TIMEOUT_MS, socketTimeout: TIMEOUT_MS });
  try {
    return await use(transport);
  } catch (err) {
    const e = err as { code?: string; response?: string };
    if (e?.code === "EAUTH") throw new MailboxRefused(refusalText(e.response ?? ""));
    throw err;
  } finally {
    transport.close();
  }
}

/** Google mailboxes over IMAP (All Mail, read-only) and SMTP, signed in with the mailbox's app password. */
export const gmail: MailboxApi = {
  async open(creds) {
    const client = new ImapFlow({ ...IMAP, auth: { user: creds.address, pass: creds.password }, logger: false, socketTimeout: TIMEOUT_MS, greetingTimeout: TIMEOUT_MS, connectionTimeout: TIMEOUT_MS });
    // A dropped socket must not crash the process: the call in flight rejects, and the job handles that.
    client.on("error", () => {});
    try {
      await client.connect();
    } catch (err) {
      client.close();
      throw refusedImap(err) ?? err;
    }
    try {
      const all = (await client.list()).find((box) => box.specialUse === "\\All");
      if (!all) throw new MailboxRefused(NO_ALL_MAIL);
      return reader(client, await client.mailboxOpen(all.path, { readOnly: true }));
    } catch (err) {
      await client.logout().catch(() => {});
      throw err;
    }
  },
  verifySend: (creds) => smtp(creds, async (transport) => {
    await transport.verify();
  }),
  send: (creds, mail) => smtp(creds, async (transport) => {
    await transport.sendMail({
      from: { name: mail.from.name, address: mail.from.address }, to: mail.to, cc: mail.cc.length ? mail.cc : undefined,
      subject: mail.subject, text: mail.text, messageId: mail.messageId,
      inReplyTo: mail.inReplyTo ?? undefined, references: mail.references.length ? mail.references : undefined,
    });
  }),
};
