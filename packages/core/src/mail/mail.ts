/** One email. text is always sent; html, when given, is the same message as simple HTML; headers are extra mail headers (List-Unsubscribe). */
export interface MailMessage { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }

/**
 * Sends email. The app injects one (RunDeps.mail) the same way it injects storage: the web app passes its SMTP mailer,
 * and tests pass a fake. Absent: email isn't set up on this server.
 */
export interface Mailer { send(message: MailMessage): Promise<void> }
