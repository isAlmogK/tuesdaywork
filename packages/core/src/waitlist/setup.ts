import type { ActionInput, ActionName, ActionOutput } from "../actions/index.ts";
import { TuesdayError } from "../runtime/errors.ts";

/** Runs one action as the person setting up the waiting list (runAction in-process, or a test account's call). */
export type WaitlistCall = <N extends ActionName>(name: N, input: ActionInput<N>) => Promise<ActionOutput<N>>;

export interface WaitlistSetup {
  workspaceId: string;
  boardId: string;
  formId: string;
  token: string;
  /** The rules: the confirmation email, stamping Joined, and the day 3 and day 10 emails. */
  rules: { confirmation: string; joined: string; day3: string; day10: string };
  /** Which parts this run made (false: an earlier run had made it), and how many rules it made. */
  created: { board: boolean; form: boolean; rules: number };
}

export const WAITLIST_WORKSPACE = "Tuesday";
export const WAITLIST_BOARD = "Waiting list";
export const WAITLIST_AFTER_SUBMIT = "You're on the list. We'll email you when Tuesday opens.";
export const WAITLIST_SUBJECT = "You're on the Tuesday waiting list";
/** The URL parameter the form's hidden Source question reads (/f/<token>?source=…). */
export const WAITLIST_SOURCE_PARAM = "source";
export const WAITLIST_DAY3_SUBJECT = "How Tuesday works with Claude";
export const WAITLIST_DAY10_SUBJECT = "The Founding 100, and moving from monday";

const FORM_TITLE = "Join the Tuesday waiting list";
const RULE_NAME = "Waiting list confirmation";
const RULE_JOINED = "Waiting list: stamp Joined";
const RULE_DAY3 = "Waiting list: day 3";
const RULE_DAY10 = "Waiting list: day 10";
const GROUP_NAME = "Signed up";
const DEFAULT_COLUMNS = ["Owner", "Status", "Due date", "Priority"];

type Option = [id: string, name: string, color: string];
const dropdown = (multiple: boolean, options: Option[]) => ({ multiple, options: options.map(([id, name, color]) => ({ id, name, color })) });

/** The board's item columns, in order. Choice ids are stable slugs, so answers read the same on every install. */
const COLUMNS: { title: string; type: string; settings?: Record<string, unknown> }[] = [
  { title: "Email", type: "email" },
  { title: "Role", type: "dropdown", settings: dropdown(false, [
    ["founder", "Founder", "purple"], ["team_lead", "Team lead", "blue"], ["developer", "Developer", "teal"],
    ["operations", "Operations", "orange"], ["other", "Other", "gray"],
  ]) },
  { title: "Team size", type: "dropdown", settings: dropdown(false, [
    ["just_me", "Just me", "gray"], ["2_10", "2 to 10", "blue"], ["11_50", "11 to 50", "green"], ["51_plus", "51 or more", "purple"],
  ]) },
  { title: "Today we use", type: "dropdown", settings: dropdown(false, [
    ["monday", "monday.com", "red"], ["clickup", "ClickUp", "purple"], ["asana", "Asana", "pink"], ["notion", "Notion", "gray"],
    ["linear_jira", "Linear or Jira", "indigo"], ["spreadsheets", "Spreadsheets", "green"], ["nothing", "Nothing yet", "yellow"],
    ["other", "Other", "orange"],
  ]) },
  { title: "Hosting", type: "dropdown", settings: dropdown(false, [
    ["hosted", "Hosted by you", "blue"], ["self_host", "Self-host", "teal"], ["either", "Either", "gray"],
  ]) },
  { title: "Interested in", type: "dropdown", settings: dropdown(true, [
    ["mcp", "AI agents through MCP", "purple"], ["automations", "Automations", "blue"], ["forms", "Forms", "green"],
    ["docs", "Docs", "orange"], ["monday_import", "Import from monday", "red"],
  ]) },
  { title: "Move first", type: "long_text" },
  { title: "Company", type: "text" },
  { title: "Source", type: "text" },
  { title: "Joined", type: "date" },
];

/** The form's questions after the name, in order: [column title, label, required]. Choice questions show buttons. */
const QUESTIONS: [title: string, label: string, required: boolean][] = [
  ["Email", "Email", true],
  ["Company", "Company", false],
  ["Role", "Role", true],
  ["Team size", "Team size", true],
  ["Today we use", "Today we use", true],
  ["Hosting", "Hosting", true],
  ["Interested in", "Interested in", false],
  ["Move first", "What would you move first?", false],
];

const confirmationBody = (contact: string) => [
  "Hi {item},",
  "",
  "Thanks for joining the Tuesday waiting list. We'll email you when the cloud version opens.",
  "",
  "The first 100 teams from this list get the founding price: $23.40 a month billed yearly for your first 24 months.",
  "",
  `We only email about the opening, the code going public, and two short notes on how Tuesday works. To be removed, write to ${contact} and we'll take you off the list.`,
].join("\n");

const removal = (contact: string) => `To be removed from the list, write to ${contact}.`;
const day3Body = (contact: string) => [
  "Hi {item},",
  "",
  "A quick note on the part of Tuesday most people ask about: working with Claude.",
  "",
  "Tuesday has an MCP server built in. MCP is an open standard that lets an AI app like Claude, Cursor or Codex use a tool directly. Once you connect it with one link, your agent can:",
  "- read a board and tell you what's late or stuck,",
  "- add and update items from your notes, emails or meetings,",
  "- set up automations you describe in a sentence.",
  "",
  "It works with the plan you already pay for. There's no AI add-on to buy.",
  "",
  "The setup guide is at https://tuesdaywork.com/llms.txt.",
  "",
  removal(contact),
].join("\n");
const day10Body = (contact: string) => [
  "Hi {item},",
  "",
  "Two things before Tuesday opens.",
  "",
  "The Founding 100: the first 100 teams from this list pay $23.40 a month billed yearly for your first 24 months. You can also prepay two years for $499.",
  "",
  "Moving from monday.com: export a board to Excel and import it, or let an agent connected to both copy it with its groups, statuses and subitems. We'll help you move.",
  "",
  "Reply to this email with anything you'd like to see first.",
  "",
  removal(contact),
].join("\n");

type Rule = ActionOutput<"automations.list">["automations"][number];

/** Finds a rule by name, or makes it. */
async function ensureRule(existing: { id: string; name: string }[], name: string, make: () => Promise<{ id: string }>) {
  const found = existing.find((r) => r.name === name);
  return found ? { id: found.id, made: false } : { id: (await make()).id, made: true };
}

/** Restores the current subject and body on a reused rule's email (by id), so an older install gets the current text. */
async function syncEmail(call: WaitlistCall, rule: Rule, subject: string, body: string) {
  const email = rule.actions.find((a) => a.type === "send_email");
  if (!email || (email.subject === subject && email.body === body)) return;
  await call("automations.update", {
    automationId: rule.id,
    actions: rule.actions.map((a) => (a === email ? { ...a, subject, body } : a)) as ActionInput<"automations.update">["actions"],
  });
}

/**
 * Builds the waiting list as ordinary Tuesday data, through actions only: a "Tuesday" workspace, a "Waiting list"
 * board, a published public form on it (with a hidden Source question filled from ?source=), a rule that emails each
 * person who signs up through that form, a rule that stamps their Joined date, and welcome emails 3 and 10 days later.
 * Safe to run again: whatever already exists (found by name, the board's first form, a rule on that form) is reused,
 * and a board made by the first version gains the Source and Joined columns, the hidden question and the new rules.
 */
export async function setupWaitlist(call: WaitlistCall, opts: { contactEmail: string }): Promise<WaitlistSetup> {
  const { workspaces } = await call("workspaces.list", {});
  const workspace = workspaces.find((w) => w.name === WAITLIST_WORKSPACE) ?? (await call("workspaces.create", { name: WAITLIST_WORKSPACE }));

  const { boards } = await call("boards.list", { workspaceId: workspace.id });
  const existing = boards.find((b) => b.name === WAITLIST_BOARD);
  const board = existing ? await ensureColumns(call, await call("boards.get", { boardId: existing.id })) : await createBoard(call, workspace.id);
  const columnId = (title: string) => {
    const col = board.columns.find((c) => c.scope === "item" && c.title === title);
    if (!col) throw new TuesdayError("invalid", `The ${WAITLIST_BOARD} board has no ${title} column. Add it back, or delete the board and run this again.`);
    return col.id;
  };

  const hiddenSource = {
    columnId: columnId("Source"), label: "Source", required: false,
    hidden: true as const, hiddenValue: { fromParam: WAITLIST_SOURCE_PARAM, fallback: "site" },
  };
  const { forms } = await call("forms.list", { boardId: board.id });
  let form = forms[0] ?? (await call("forms.create", {
    boardId: board.id,
    title: FORM_TITLE,
    questions: [
      { columnId: "name", label: "Your name", required: true },
      ...QUESTIONS.map(([title, label, required]) => {
        const id = columnId(title);
        const isChoice = board.columns.find((c) => c.id === id)!.type === "dropdown";
        return { columnId: id, label, required, ...(isChoice ? { display: "buttons" as const } : {}) };
      }),
      hiddenSource,
    ],
    afterSubmit: { text: WAITLIST_AFTER_SUBMIT },
    access: "public",
    design: { accent: "blue", band: false },
    publish: true,
  }));

  if (!form.questions.some((q) => q.hidden && q.columnId === hiddenSource.columnId)) {
    form = await call("forms.update", { formId: form.id, questions: [...form.questions, hiddenSource], publish: true });
  }
  const formId = form.id;

  const { automations } = await call("automations.list", { boardId: board.id });
  // The confirmation is found the way the first version made it (any rule on this form), so a v1 install reuses its own.
  // Stamping Joined is also a rule on this form: skip it by name.
  const confirmation = automations.find((r) => r.name === RULE_NAME)
    ?? automations.find((r) => r.trigger.type === "item_created" && r.trigger.formId === formId && r.name !== RULE_JOINED);
  const rule = confirmation ?? (await call("automations.create", {
    boardId: board.id,
    name: RULE_NAME,
    trigger: { type: "item_created", formId: form.id },
    actions: [{ type: "send_email", to: columnId("Email"), subject: WAITLIST_SUBJECT, body: confirmationBody(opts.contactEmail) }],
  }));

  const joined = await ensureRule(automations, RULE_JOINED, () => call("automations.create", {
    boardId: board.id, name: RULE_JOINED, trigger: { type: "item_created", formId },
    actions: [{ type: "set_column", columnId: columnId("Joined"), value: "today" }],
  }));
  if (confirmation) await syncEmail(call, confirmation, WAITLIST_SUBJECT, confirmationBody(opts.contactEmail));
  const day = async (name: string, offsetDays: number, subject: string, body: string) => {
    const found = automations.find((r) => r.name === name);
    if (found) await syncEmail(call, found, subject, body);
    return ensureRule(automations, name, () =>
      call("automations.create", {
        boardId: board.id, name, trigger: { type: "date_arrives", columnId: columnId("Joined"), offsetDays, time: "10:00" },
        actions: [{ type: "send_email", to: columnId("Email"), subject, body }],
      }));
  };
  const day3 = await day(RULE_DAY3, 3, WAITLIST_DAY3_SUBJECT, day3Body(opts.contactEmail));
  const day10 = await day(RULE_DAY10, 10, WAITLIST_DAY10_SUBJECT, day10Body(opts.contactEmail));

  return {
    workspaceId: workspace.id, boardId: board.id, formId, token: form.token,
    rules: { confirmation: rule.id, joined: joined.id, day3: day3.id, day10: day10.id },
    created: { board: !existing, form: forms.length === 0, rules: [!confirmation, joined.made, day3.made, day10.made].filter(Boolean).length },
  };
}

/** Adds the waiting-list columns a board lacks (by title), so a board made by an earlier version gains the new ones. */
async function ensureColumns(call: WaitlistCall, board: ActionOutput<"boards.get">) {
  const have = new Set(board.columns.filter((c) => c.scope === "item").map((c) => c.title));
  const missing = COLUMNS.filter((col) => !have.has(col.title));
  if (missing.length === 0) return board;
  for (const col of missing) await call("columns.create", { boardId: board.id, type: col.type, title: col.title, ...(col.settings ? { settings: col.settings } : {}) });
  return call("boards.get", { boardId: board.id });
}

/** A new board without the default task columns, its group renamed, and the waiting-list columns in order. */
async function createBoard(call: WaitlistCall, workspaceId: string) {
  const board = await call("boards.create", { workspaceId, name: WAITLIST_BOARD, icon: "inbox", color: "blue" });
  for (const col of board.columns) {
    if (col.scope === "item" && DEFAULT_COLUMNS.includes(col.title)) await call("columns.delete", { columnId: col.id });
  }
  for (const group of board.groups) await call("groups.update", { groupId: group.id, name: GROUP_NAME });
  for (const col of COLUMNS) await call("columns.create", { boardId: board.id, type: col.type, title: col.title, ...(col.settings ? { settings: col.settings } : {}) });
  return call("boards.get", { boardId: board.id });
}
