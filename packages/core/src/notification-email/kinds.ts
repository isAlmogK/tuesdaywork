/** The Inbox kinds that may email. Automation rows never do. */
export const EMAIL_KINDS = ["mention", "assigned", "comment"] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];
export const isEmailKind = (k: string): k is EmailKind => (EMAIL_KINDS as readonly string[]).includes(k);

/** The user_prefs column that switches each kind. */
export const EMAIL_PREF_COLUMN = { mention: "emailMentions", assigned: "emailAssigned", comment: "emailComments" } as const satisfies Record<EmailKind, string>;
