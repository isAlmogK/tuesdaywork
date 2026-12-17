/**
 * The mailbox a team connected, as core sees it. The app injects a MailboxRuntime (RunDeps.mailboxes) the way it
 * injects GoogleRuntime: the web app passes one that talks IMAP and SMTP to Google, and tests pass a fake.
 */
export interface MailAddress { address: string; name: string }
export interface MailCredentials { address: string; password: string }

/** The All Mail folder's identity and its next UID. A changed uidValidity means every stored UID is void. */
export interface MailFolderState { uidValidity: string; uidNext: number }

/** What listing returns for a message: enough to match it to an item without downloading it. */
export interface MailEnvelope {
  uid: number;
  /** Google's thread id. */
  threadId: string;
  /** The Message-ID header, angle brackets included. Never empty: the runtime makes one up for a message without it. */
  messageId: string;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  subject: string;
  /** ISO date-time. */
  date: string;
}

/** content is null for an attachment over 25 MB: it is listed, not kept. */
export interface MailAttachment { name: string; mime: string; size: number; content: Uint8Array | null }

export interface MailFull extends MailEnvelope {
  inReplyTo: string | null;
  references: string[];
  /** The text part, or the HTML part converted to text. */
  text: string;
  /** An Auto-Submitted header other than "no", or X-Autoreply. */
  autoReply: boolean;
  attachments: MailAttachment[];
}

export interface OutgoingMail {
  from: MailAddress; to: string[]; cc: string[]; subject: string; text: string;
  messageId: string; inReplyTo: string | null; references: string[];
}

/** One signed-in IMAP session on the mailbox's All Mail folder. Always close it. */
export interface MailReader {
  state(): Promise<MailFolderState>;
  /** Envelopes with a UID above afterUid, lowest first, at most limit. */
  list(afterUid: number, limit: number): Promise<MailEnvelope[]>;
  /** Envelopes of mail from or to this address, newest first, at most limit. */
  search(address: string, limit: number): Promise<MailEnvelope[]>;
  /** Envelopes of mail dated on or after since, newest first, at most limit. */
  recent(since: Date, limit: number): Promise<MailEnvelope[]>;
  /** Envelopes of one Google thread, oldest first: its newest limit messages. Empty for a thread id Google didn't give. */
  thread(threadId: string, limit: number): Promise<MailEnvelope[]>;
  /** The whole message, or null when it can't be read (gone, or it can't be parsed). */
  fetch(uid: number): Promise<MailFull | null>;
  close(): Promise<void>;
}

/** Google refused the sign-in (a revoked app password, 2-Step Verification off, All Mail hidden from IMAP). */
export class MailboxRefused extends Error {
  constructor(public reason: string) {
    super(reason);
    this.name = "MailboxRefused";
  }
}

/** Every method throws MailboxRefused when Google refuses the sign-in, and a plain Error for network trouble. */
export interface MailboxApi {
  open(creds: MailCredentials): Promise<MailReader>;
  /** Signs in over SMTP without sending. */
  verifySend(creds: MailCredentials): Promise<void>;
  send(creds: MailCredentials, mail: OutgoingMail): Promise<void>;
}

/** secret encrypts the stored app passwords (TUESDAY_SECRET_KEY). */
export interface MailboxRuntime { secret: string; api: MailboxApi }
