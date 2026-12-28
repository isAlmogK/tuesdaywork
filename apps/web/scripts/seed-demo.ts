/**
 * Fills the demo database with an invented studio's launch work, for the landing page screenshots:
 * pnpm --filter @tuesday/web demo:seed
 *
 * Writes only to DEMO_DATABASE_URL (default postgres://localhost:5432/tuesday_demo) and refuses any database
 * whose name lacks "demo". Creates and migrates the database when it is missing. Each run wipes the demo team and
 * fills it again. Only the Better Auth user, organization and member rows are inserted directly; everything else
 * goes through runAction as the team's people (and once as an AI agent), and at the end the log's timestamps are spread
 * over the last two days. Uploads go to the app's file storage. All people, companies and products are invented.
 * The Sales pipeline board's mailbox, emails, rule runs and Inbox entries are inserted directly (see buildSales).
 */
import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { eq, like } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import sharp from "sharp";
import { createDb, createEventBus, roleFromMemberRole, runAction, runJobs, schema, storageFromEnv } from "@tuesday/core";
import type { ActionInput, ActionName, ActionOutput, Actor, Via } from "@tuesday/core";
import { type BoardShape, type ReplyLabel, summaryText } from "@tuesday/core/automation-text";
import { leadBoard, leadRules } from "../src/automations/lead-rules.ts";
import { TEST_APP_PASSWORD, TEST_MAIL_SECRET } from "../src/lib/test-gmail.ts";

const url = process.env.DEMO_DATABASE_URL ?? "postgres://localhost:5432/tuesday_demo";
const dbName = decodeURIComponent(new URL(url).pathname.slice(1));
if (!/(^|[_-])demo($|[_-])/.test(dbName)) {
  console.error(`Refusing to seed "${dbName}": the demo database's name must contain "demo".`);
  process.exit(1);
}

const SLUG = "lumen-demo-studio";
/** Maya's second team, so My Work and Inbox show work from two teams. */
const SIDE_SLUG = `${SLUG}-side`;
const EMAIL_DOMAIN = "demo.test";

/** The press kit's Markdown file, which the landing page shows in the file viewer. */
const PRESS_RELEASE = `# Field Notes 2.0

Sync that never loses a note, even when you write offline.

## What's new

- **Offline first.** Write on a plane, and your notes merge when you land.
- **Shared notebooks.** Edit together, with every change signed.
- **Faster search.** Results appear as you type.

## Press kit

| File | Use it for |
| --- | --- |
| editor-hero.png | The top of your story |
| sync-in-action.png | The section on offline work |
| logo-pack.zip | Light and dark backgrounds |

## Before we send it

- [x] Pick the lead screenshot
- [x] Export the logo pack
- [ ] Add a quote from a beta reader
`;

async function ensureDatabase() {
  const admin = new URL(url);
  admin.pathname = "/postgres";
  // core's pool (pg), on the server's postgres database.
  const client = createDb(admin.toString()).$client;
  try {
    const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [dbName]);
    if (!rowCount) {
      // The name passed the check above and comes from our own URL; quote it as an identifier.
      await client.query(`create database "${dbName.replace(/"/g, '""')}"`);
      console.log(`Created database ${dbName}.`);
    }
  } finally {
    await client.end();
  }
}

await ensureDatabase();
const db = createDb(url);
// fileURLToPath, not .pathname: the checkout path has a space.
await migrate(db, { migrationsFolder: fileURLToPath(new URL("../../../packages/core/drizzle", import.meta.url)) });

const { organization, member, user } = schema;
const bus = createEventBus();
// The web app's own file storage (TUESDAY_FILES_DIR, default ./data/files at the repo root), so the demo's uploads
// open in the app the capture script starts.
const storage = storageFromEnv(process.env);

// ---------------------------------------------------------------------------------------------------------------
// Dates relative to today, in this machine's time zone (the team gets the same zone, so My Work agrees).

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const day = (offset: number) => {
  const d = new Date(`${todayIso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
};

// ---------------------------------------------------------------------------------------------------------------
// People (Better Auth rows).

const PEOPLE = [
  { key: "maya", name: "Maya Okafor", role: "owner" },
  { key: "theo", name: "Theo Lindqvist", role: "member" },
  { key: "priya", name: "Priya Raman", role: "member" },
  { key: "sam", name: "Sam Delgado", role: "member" },
] as const;
type PersonKey = (typeof PEOPLE)[number]["key"];

async function wipe() {
  // Members, workspaces, boards, items, rules and forms cascade from the organization; sessions from the users.
  await db.delete(organization).where(eq(organization.slug, SLUG));
  await db.delete(organization).where(eq(organization.slug, SIDE_SLUG));
  await db.delete(user).where(like(user.email, `%@${EMAIL_DOMAIN}`));
}

async function insertPeople() {
  const now = new Date();
  const accountId = randomUUID();
  const ids = {} as Record<PersonKey, string>;
  for (const p of PEOPLE) {
    ids[p.key] = randomUUID();
    await db.insert(user).values({ id: ids[p.key], name: p.name, email: `${p.key}@${EMAIL_DOMAIN}`, emailVerified: true, createdAt: now, updatedAt: now });
  }
  await db.insert(organization).values({ id: accountId, name: "Lumen Studio", slug: SLUG, createdAt: now });
  for (const p of PEOPLE) {
    await db.insert(member).values({ id: randomUUID(), organizationId: accountId, userId: ids[p.key], role: p.role, createdAt: now });
  }
  return { accountId, ids };
}

type Call = <N extends ActionName>(name: N, input: ActionInput<N>) => Promise<ActionOutput<N>>;
/** People work "in Tuesday" (via ui), so the activity log reads as it does for a real team; `via` "mcp" is an AI agent. */
const caller = (accountId: string, userId: string, memberRole: string, via: Via = "ui"): Call => {
  const actor: Actor = { userId, role: roleFromMemberRole(memberRole), via };
  return (name, input) => runAction({ db, bus, storage }, { name, input, accountId, actor }) as never;
};

// ---------------------------------------------------------------------------------------------------------------
// Board helpers.

type Board = ActionOutput<"boards.get">;
type Label = { id: string; name: string; color: string };

const itemColumn = (board: Board, title: string) => {
  const col = board.columns.find((c) => c.scope === "item" && c.title === title);
  if (!col) throw new Error(`No ${title} column on ${board.name}`);
  return col;
};
const subitemColumn = (board: Board, title: string) => {
  const col = board.columns.find((c) => c.scope === "subitem" && c.title === title);
  if (!col) throw new Error(`No subitem ${title} column on ${board.name}`);
  return col;
};
const labelsOf = (col: { settings: Record<string, unknown> }) => (col.settings.labels ?? []) as Label[];
const labelId = (col: { settings: Record<string, unknown> }, name: string) => {
  const found = labelsOf(col).find((l) => l.name === name);
  if (!found) throw new Error(`No label ${name}`);
  return found.id;
};

// ---------------------------------------------------------------------------------------------------------------
// The Launch board: Field Notes 2.0.

type P = PersonKey;
interface LaunchItem {
  name: string;
  owner: P[];
  status: "In Progress" | "Done" | "Stuck" | "To Do";
  due?: number;
  timeline?: [number, number];
  priority?: "Critical" | "High" | "Medium" | "Low";
  budget?: number;
  tags?: string[];
  subitems?: { name: string; owner: P; status: LaunchItem["status"]; due?: number }[];
  /** Mentioning Maya puts the comment in her Inbox. */
  comments?: { by: P; body: string; mentionsMaya?: true }[];
  /** Changes after the item is made, in order, for its activity log. `via` "mcp": an AI agent made the change. */
  history?: { by: P; via?: "mcp"; status?: LaunchItem["status"]; due?: number; priority?: LaunchItem["priority"]; owner?: P[] }[];
  /** Uploaded to the item's Files cell. */
  files?: DemoFile[];
  /** Updates posted with one attached file, after the comments. */
  updateFiles?: { by: P; body: string; file: DemoFile }[];
}

type DemoFile = { name: string; by: P } & ({ image: string } | { text: string });

const THIS_WEEK: LaunchItem[] = [
  {
    name: "Fix notebook sync conflicts", owner: ["theo"], status: "Stuck", due: -1, timeline: [-6, -1], priority: "Critical",
    tags: ["Sync"],
    subitems: [
      { name: "Reproduce with two devices offline", owner: "theo", status: "Done", due: -4 },
      { name: "Write merge test cases", owner: "theo", status: "In Progress", due: 0 },
      { name: "Patch the conflict resolver", owner: "theo", status: "To Do", due: 2 },
    ],
    comments: [
      { by: "theo", body: "Blocked on the server team's schema change. Pairing with them tomorrow morning." },
      { by: "theo", body: "@Maya Okafor the schema change lands Thursday. Can the merge tests slip to Friday without moving launch?", mentionsMaya: true },
    ],
    files: [{ name: "sync-conflict-log.txt", by: "theo", text: "12:04:11 device A wrote note 8812 (offline)\n12:04:19 device B wrote note 8812 (offline)\n12:09:02 merge kept B, dropped A\n" }],
  },
  {
    name: "Partner newsletter placement", owner: ["maya", "sam"], status: "Stuck", due: -1, timeline: [-5, -1], priority: "Medium", budget: 1500, tags: ["Partners"],
    comments: [{ by: "sam", body: "Waiting for Northwind Letters to confirm the 9 December slot." }],
  },
  { name: "Load test the export service", owner: ["theo"], status: "In Progress", due: 0, timeline: [-3, 0], priority: "High", budget: 650, tags: ["Backend"] },
  { name: "Confirm the launch-day support rota", owner: ["maya"], status: "To Do", due: 0, priority: "Low", tags: ["Support"] },
  {
    name: "Finalize pricing page copy", owner: ["sam", "maya"], status: "To Do", due: 3, timeline: [-3, 1], priority: "Medium", budget: 1200, tags: ["Website", "Copy"],
    history: [
      { by: "sam", status: "In Progress" },
      { by: "maya", via: "mcp", due: 1 },
      { by: "sam", priority: "High" },
    ],
    comments: [{ by: "sam", body: "Second draft is in the doc. The Team plan line still reads long; I'll cut it after lunch." }],
  },
  {
    name: "Record the onboarding video", owner: ["priya"], status: "In Progress", due: 2, timeline: [-2, 2], priority: "Medium", budget: 2400, tags: ["Video"],
    subitems: [
      { name: "Write the script", owner: "sam", status: "Done", due: -2 },
      { name: "Record the voice-over", owner: "priya", status: "In Progress", due: 1 },
      { name: "Edit and caption", owner: "priya", status: "To Do", due: 2 },
    ],
  },
  { name: "Beta invite email, wave 2", owner: ["sam"], status: "To Do", due: 2, timeline: [1, 2], priority: "Medium", budget: 300, tags: ["Email"] },
  {
    name: "Press kit: screenshots and logo pack", owner: ["priya"], status: "In Progress", due: 3, timeline: [-1, 3], priority: "High", budget: 800, tags: ["Press", "Design"],
    files: [
      { name: "editor-hero.png", by: "priya", image: "#2563eb" },
      { name: "sync-in-action.png", by: "priya", image: "#7c3aed" },
      { name: "logo-pack.zip", by: "priya", text: "Field Notes logo pack: mark, wordmark, light and dark." },
      { name: "press-release-draft.md", by: "maya", text: PRESS_RELEASE },
    ],
    comments: [
      { by: "priya", body: "@Maya Okafor the logo pack and two editor screenshots are up. Which one leads the press page?", mentionsMaya: true },
      { by: "maya", body: "The editor one. The sync shot goes second." },
    ],
    updateFiles: [{ by: "priya", body: "A mock of the press page with the editor shot on top.", file: { name: "press-page-mock.png", by: "priya", image: "#0d9488" } }],
  },
  { name: "Accessibility pass on the editor", owner: ["priya", "theo"], status: "In Progress", due: 3, timeline: [-4, 3], priority: "High", tags: ["Design", "Accessibility"] },
  {
    name: "App Store listing and release notes", owner: ["maya"], status: "In Progress", due: 4, timeline: [0, 4], priority: "High", tags: ["Mobile", "Copy"],
    subitems: [
      { name: "Write the release notes", owner: "maya", status: "Done", due: -1 },
      { name: "Update the listing screenshots", owner: "priya", status: "In Progress", due: 3 },
    ],
  },
  {
    name: "Set up launch analytics", owner: ["theo"], status: "To Do", due: 5, timeline: [3, 5], priority: "Medium", tags: ["Analytics"],
    history: [{ by: "theo", owner: ["theo", "maya"] }],
  },
];

const NEXT_UP: LaunchItem[] = [
  { name: "Migrate legacy templates", owner: ["theo"], status: "In Progress", due: 9, timeline: [2, 9], priority: "Medium", tags: ["Backend"] },
  { name: "Update help center articles", owner: ["priya"], status: "In Progress", due: 10, timeline: [4, 10], priority: "Low", budget: 400, tags: ["Docs"] },
  { name: "Translate onboarding (ES, DE)", owner: ["priya"], status: "To Do", due: 11, timeline: [6, 11], priority: "Low", budget: 1800, tags: ["Localization"] },
  { name: "Launch-day blog post", owner: ["sam"], status: "To Do", due: 12, timeline: [8, 12], priority: "High", budget: 400, tags: ["Blog", "Copy"] },
  { name: "Final QA on Android tablets", owner: ["theo"], status: "To Do", due: 13, timeline: [10, 13], priority: "High", tags: ["Mobile", "QA"] },
  { name: "Product Hunt launch prep", owner: ["maya"], status: "To Do", due: 15, timeline: [11, 15], priority: "High", tags: ["Community"] },
  { name: "Paid social campaign", owner: ["sam"], status: "To Do", due: 16, timeline: [14, 28], priority: "Medium", budget: 5000, tags: ["Ads"] },
  { name: "Webinar: what's new in 2.0", owner: ["maya", "sam"], status: "To Do", due: 18, timeline: [16, 18], priority: "Medium", budget: 900, tags: ["Events"] },
  { name: "Thank-you party for beta testers", owner: ["maya"], status: "To Do", due: 21, priority: "Low", budget: 1200, tags: ["Community", "Events"] },
];

const DONE: LaunchItem[] = [
  { name: "Usability test, round 2", owner: ["priya"], status: "Done", due: -5, timeline: [-9, -5], priority: "Medium", budget: 750, tags: ["Research"] },
  { name: "Search indexing rewrite", owner: ["theo"], status: "Done", due: -6, timeline: [-20, -6], priority: "High", tags: ["Backend"] },
  { name: "Offline mode for mobile", owner: ["theo"], status: "Done", due: -8, timeline: [-24, -8], priority: "Critical", tags: ["Mobile"] },
  { name: "Landing page wireframes", owner: ["priya"], status: "Done", due: -9, timeline: [-13, -9], priority: "Medium", budget: 600, tags: ["Website", "Design"] },
  { name: "Beta feedback survey", owner: ["sam"], status: "Done", due: -10, timeline: [-14, -10], priority: "Medium", budget: 150, tags: ["Research"] },
  { name: "Pricing for the Team plan", owner: ["maya"], status: "Done", due: -12, priority: "High", tags: ["Pricing"] },
  { name: "New editor toolbar design", owner: ["priya"], status: "Done", due: -14, timeline: [-21, -14], priority: "High", tags: ["Design"] },
  { name: "Beta invite email, wave 1", owner: ["sam"], status: "Done", due: -15, priority: "Medium", budget: 300, tags: ["Email"] },
  { name: "Name check for Field Notes 2.0", owner: ["maya"], status: "Done", due: -18, priority: "Low", budget: 450, tags: ["Legal"] },
  { name: "Pick the launch date", owner: ["maya"], status: "Done", due: -21, priority: "Medium" },
];

/** Beta feedback that came in through the form: assigned to Maya by the form rule. */
const FROM_FORM: { name: string; priority: LaunchItem["priority"]; details: string; email: string }[] = [
  { name: "PDF export cuts off wide tables", priority: "High", details: "Any table wider than the page loses its last column in the PDF.", email: "ines@cedarhollow.test" },
  { name: "Let me pin a notebook to the sidebar", priority: "Low", details: "I open the same two notebooks every day.", email: "kofi@brightlane.test" },
];

async function buildLaunch(call: Call, people: Record<P, string>, workspaceId: string) {
  let board = await call("boards.create", {
    workspaceId, name: "Launch", icon: "rocket", color: "blue",
    description: "Everything that ships with Field Notes 2.0.",
  });
  const [firstGroup] = board.groups;
  await call("groups.update", { groupId: firstGroup!.id, name: "This week", color: "blue" });
  const nextUp = await call("groups.create", { boardId: board.id, name: "Next up", color: "purple" });
  const done = await call("groups.create", { boardId: board.id, name: "Done", color: "gray" });

  // Owner, Status, Due date and Priority come with the board; Timeline, Budget and Tags go between them, in order.
  const status = itemColumn(board, "Status");
  await call("columns.create", { boardId: board.id, type: "timeline", title: "Timeline" });
  await call("columns.create", { boardId: board.id, type: "numbers", title: "Budget", settings: { unit: "$", unitPosition: "left", summary: "sum" } });
  await call("columns.create", { boardId: board.id, type: "tags", title: "Tags" });
  await call("columns.create", { boardId: board.id, type: "files", title: "Files" });
  // The beta feedback form's answers; they sit after Tags.
  await call("columns.create", { boardId: board.id, type: "long_text", title: "Details" });
  await call("columns.create", { boardId: board.id, type: "email", title: "Reporter" });
  // Computed columns, after the form's answers: the span of the item's subitem dates, and how long is left.
  await call("columns.create", {
    boardId: board.id, type: "rollup", title: "Steps due",
    settings: { sourceColumnId: subitemColumn(board, "Due date").id, function: "span" },
  });
  await call("columns.create", {
    boardId: board.id, type: "formula", title: "Days left",
    settings: {
      expression: 'IF({Status} = "Done", "Done", IF({Due date}, IF({Due date} < TODAY(), "Overdue", IF({Due date} = TODAY(), "Due today", ' +
        'IF(DAYS({Due date}, TODAY()) = 1, "1 day", DAYS({Due date}, TODAY()) & " days"))), ""))',
    },
  });
  board = await call("boards.get", { boardId: board.id });

  // Column order and widths: at 1440px wide, the screenshot shows every column through Tags, and Timeline starts at
  // the right edge (the table scrolls sideways for the rest, to the computed columns at the end).
  const layout: [title: string, width: number][] = [
    ["Owner", 110], ["Status", 140], ["Due date", 120], ["Priority", 120], ["Budget", 110], ["Tags", 180],
    ["Timeline", 170], ["Files", 200], ["Details", 240], ["Reporter", 200], ["Steps due", 170], ["Days left", 130],
  ];
  for (const [i, [title, width]] of layout.entries()) {
    const c = itemColumn(board, title);
    await call("columns.update", { columnId: c.id, position: i + 1, settings: { width } });
  }
  board = await call("boards.get", { boardId: board.id });

  const col = (title: string) => itemColumn(board, title);
  const sub = (title: string) => subitemColumn(board, title);
  const ids: Record<string, string> = {};

  const create = async (groupId: string, it: LaunchItem) => {
    const values: Record<string, unknown> = {
      [col("Owner").id]: it.owner.map((p) => people[p]),
      [col("Status").id]: labelId(col("Status"), it.status),
    };
    if (it.due !== undefined) values[col("Due date").id] = { date: day(it.due) };
    if (it.timeline) values[col("Timeline").id] = { from: day(it.timeline[0]), to: day(it.timeline[1]) };
    if (it.priority) values[col("Priority").id] = labelId(col("Priority"), it.priority);
    if (it.budget !== undefined) values[col("Budget").id] = it.budget;
    if (it.tags) values[col("Tags").id] = it.tags;
    const item = await call("items.create", { boardId: board.id, groupId, name: it.name, values });
    ids[it.name] = item.id;
    for (const s of it.subitems ?? []) {
      const sv: Record<string, unknown> = { [sub("Owner").id]: [people[s.owner]], [sub("Status").id]: labelId(sub("Status"), s.status) };
      if (s.due !== undefined) sv[sub("Due date").id] = { date: day(s.due) };
      await call("items.create", { boardId: board.id, parentId: item.id, name: s.name, values: sv });
    }
    return item;
  };

  for (const it of THIS_WEEK) await create(firstGroup!.id, it);
  for (const it of NEXT_UP) await create(nextUp.id, it);
  for (const f of FROM_FORM) {
    await call("items.create", {
      boardId: board.id, groupId: nextUp.id, name: f.name,
      values: {
        [col("Owner").id]: [people.maya], [col("Status").id]: labelId(col("Status"), "To Do"),
        [col("Priority").id]: labelId(col("Priority"), f.priority!), [col("Tags").id]: ["Feedback"],
        [col("Details").id]: f.details, [col("Reporter").id]: f.email,
      },
    });
  }
  for (const it of DONE) await create(done.id, it);

  return { board, groups: { thisWeek: firstGroup!.id, nextUp: nextUp.id, done: done.id }, ids, all: [...THIS_WEEK, ...NEXT_UP, ...DONE] };
}

/** A press screenshot stand-in: a flat colour with the product's name, as a PNG. */
const demoImage = (color: string) => sharp(Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="${color}"/>` +
  `<text x="40" y="360" font-family="Helvetica, Arial, sans-serif" font-size="44" font-weight="700" fill="#ffffff">Field Notes 2.0</text></svg>`,
)).png().toBuffer();

/** Each item's later changes, files and comments, as its people (and, once, an AI agent) made them. */
async function addLaunchHistory(
  as: (p: P, via?: Via) => Call, board: Board, people: Record<P, string>, ids: Record<string, string>, all: LaunchItem[], mayaId: string,
) {
  const col = (title: string) => itemColumn(board, title);
  for (const it of all) {
    const itemId = ids[it.name]!;
    for (const h of it.history ?? []) {
      const values: Record<string, unknown> = {};
      if (h.status) values[col("Status").id] = labelId(col("Status"), h.status);
      if (h.due !== undefined) values[col("Due date").id] = { date: day(h.due) };
      if (h.priority) values[col("Priority").id] = labelId(col("Priority"), h.priority);
      if (h.owner) values[col("Owner").id] = h.owner.map((p) => people[p]);
      await as(h.by, h.via === "mcp" ? "mcp" : "ui")("items.update", { itemId, values });
    }
    for (const f of it.files ?? []) {
      const bytes = "image" in f ? await demoImage(f.image) : Buffer.from(f.text);
      await as(f.by)("files.upload", { name: f.name, contentBase64: bytes.toString("base64"), itemId, columnId: col("Files").id });
    }
    for (const c of it.comments ?? []) {
      await as(c.by)("comments.create", { itemId, body: c.body, ...(c.mentionsMaya ? { mentions: [mayaId] } : {}) });
    }
    for (const u of it.updateFiles ?? []) {
      const bytes = "image" in u.file ? await demoImage(u.file.image) : Buffer.from(u.file.text);
      const { file } = await as(u.by)("files.upload", { name: u.file.name, contentBase64: bytes.toString("base64"), itemId, forUpdate: true });
      await as(u.by)("comments.create", { itemId, body: u.body, fileIds: [file.id] });
    }
  }
}

async function buildLaunchForm(call: Call, board: Board, nextUpGroupId: string) {
  const col = (title: string) => itemColumn(board, title);
  return call("forms.create", {
    boardId: board.id,
    title: "Beta feedback",
    intro: "Thanks for trying Field Notes 2.0 early. Tell us what got in your way and we'll read every answer before launch.",
    questions: [
      { columnId: "name", label: "What happened?", required: true },
      { columnId: col("Details").id, label: "Tell us more", help: "What you expected, and what you saw instead.", required: false },
      { columnId: col("Priority").id, label: "How much does it get in your way?", required: true, display: "buttons" },
      { columnId: col("Reporter").id, label: "Your email", help: "Only if you'd like us to follow up.", required: false },
    ],
    groupId: nextUpGroupId,
    afterSubmit: { text: "Thank you. It's on our launch board now." },
    access: "public",
    design: { accent: "blue", band: true },
    publish: true,
  });
}

async function buildLaunchRules(call: Call, board: Board, groups: { done: string }, formId: string, mayaId: string) {
  const col = (title: string) => itemColumn(board, title);
  await call("automations.create", {
    boardId: board.id, name: "Finished work moves to Done",
    trigger: { type: "column_changed", columnId: col("Status").id, to: labelId(col("Status"), "Done") },
    actions: [{ type: "move_to_group", groupId: groups.done }],
  });
  await call("automations.create", {
    boardId: board.id, name: "Due date reminder",
    trigger: { type: "date_arrives", columnId: col("Due date").id, offsetDays: 0, time: "09:00" },
    actions: [{ type: "notify", person: col("Owner").id, message: "{item} is due today." }],
  });
  await call("automations.create", {
    boardId: board.id, name: "Beta feedback goes to Maya",
    trigger: { type: "item_created", formId },
    actions: [{ type: "assign_person", columnId: col("Owner").id, person: mayaId }],
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Content calendar: a status built for kanban lanes.

const CONTENT: { name: string; owner: P; stage: string; date: number; channel: string; group: "dec" | "nov" }[] = [
  { name: "Field Notes 2.0 is here", owner: "sam", stage: "Writing", date: 20, channel: "Blog", group: "dec" },
  { name: "Launch-day newsletter", owner: "sam", stage: "Idea", date: 20, channel: "Newsletter", group: "dec" },
  { name: "60-second tour of the new editor", owner: "priya", stage: "In review", date: 18, channel: "Video", group: "dec" },
  { name: "How we rebuilt sync", owner: "theo", stage: "Writing", date: 22, channel: "Blog", group: "dec" },
  { name: "Countdown post: 7 days to go", owner: "sam", stage: "Scheduled", date: 13, channel: "Social", group: "dec" },
  { name: "Countdown post: 3 days to go", owner: "sam", stage: "Scheduled", date: 17, channel: "Social", group: "dec" },
  { name: "Templates gallery roundup", owner: "priya", stage: "Idea", date: 27, channel: "Blog", group: "dec" },
  { name: "Customer story: Cedar Hollow Press", owner: "maya", stage: "In review", date: 15, channel: "Blog", group: "dec" },
  { name: "Webinar invite", owner: "maya", stage: "Writing", date: 3, channel: "Newsletter", group: "dec" },
  { name: "Keyboard shortcuts cheat sheet", owner: "priya", stage: "Idea", date: 30, channel: "Social", group: "dec" },
  { name: "Reader mail: your notebook setups", owner: "sam", stage: "Idea", date: 29, channel: "Newsletter", group: "dec" },
  { name: "Field guide: notes for researchers", owner: "maya", stage: "Idea", date: 33, channel: "Blog", group: "dec" },
  { name: "Year in review", owner: "maya", stage: "Idea", date: 35, channel: "Blog", group: "dec" },
  { name: "Moving from 1.x: a migration guide", owner: "theo", stage: "Writing", date: 14, channel: "Blog", group: "dec" },
  { name: "Shortcut of the week #12", owner: "priya", stage: "Writing", date: 7, channel: "Social", group: "dec" },
  { name: "Press release draft", owner: "maya", stage: "In review", date: 12, channel: "Blog", group: "dec" },
  { name: "Launch FAQ", owner: "sam", stage: "In review", date: 17, channel: "Blog", group: "dec" },
  { name: "Beta tester spotlight", owner: "sam", stage: "Scheduled", date: 6, channel: "Social", group: "dec" },
  { name: "Search, rebuilt: a short demo", owner: "theo", stage: "Published", date: -11, channel: "Video", group: "nov" },
  { name: "Beta wave 2 announcement", owner: "sam", stage: "Published", date: -2, channel: "Social", group: "nov" },
  { name: "November product update", owner: "maya", stage: "Published", date: -5, channel: "Newsletter", group: "nov" },
  { name: "Offline mode, explained", owner: "theo", stage: "Published", date: -8, channel: "Blog", group: "nov" },
  { name: "Behind the toolbar redesign", owner: "priya", stage: "Scheduled", date: 4, channel: "Video", group: "nov" },
];

async function buildContentCalendar(call: Call, people: Record<P, string>, workspaceId: string) {
  let board = await call("boards.create", { workspaceId, name: "Content calendar", icon: "calendar", color: "purple" });
  const [first] = board.groups;
  await call("groups.update", { groupId: first!.id, name: "December", color: "blue" });
  const nov = await call("groups.create", { boardId: board.id, name: "Late November", color: "indigo" });
  await call("columns.delete", { columnId: itemColumn(board, "Priority").id });
  await call("columns.update", { columnId: itemColumn(board, "Due date").id, title: "Publish date" });
  const stages: Label[] = [
    { id: randomUUID(), name: "Idea", color: "gray" },
    { id: randomUUID(), name: "Writing", color: "orange" },
    { id: randomUUID(), name: "In review", color: "purple" },
    { id: randomUUID(), name: "Scheduled", color: "blue" },
    { id: randomUUID(), name: "Published", color: "green" },
  ];
  await call("columns.update", { columnId: itemColumn(board, "Status").id, title: "Stage", settings: { labels: stages, doneLabelIds: [stages[4]!.id], doneLabelId: null } });
  const channels: Label[] = [
    { id: "blog", name: "Blog", color: "blue" },
    { id: "newsletter", name: "Newsletter", color: "purple" },
    { id: "social", name: "Social", color: "pink" },
    { id: "video", name: "Video", color: "teal" },
  ];
  await call("columns.create", { boardId: board.id, type: "dropdown", title: "Channel", settings: { multiple: false, options: channels } });
  board = await call("boards.get", { boardId: board.id });
  const col = (title: string) => itemColumn(board, title);
  for (const c of CONTENT) {
    await call("items.create", {
      boardId: board.id, groupId: c.group === "dec" ? first!.id : nov.id, name: c.name,
      values: {
        [col("Owner").id]: [people[c.owner]],
        [col("Stage").id]: stages.find((s) => s.name === c.stage)!.id,
        [col("Publish date").id]: { date: day(c.date) },
        [col("Channel").id]: [channels.find((ch) => ch.name === c.channel)!.id],
      },
    });
  }
  return board;
}

// ---------------------------------------------------------------------------------------------------------------
// The launch plan: a doc in the Studio's Launch folder, linked to items on the Launch board.

async function buildLaunchDoc(call: Call, workspaceId: string, items: Record<string, string>) {
  const link = (name: string) => {
    const id = items[name];
    if (!id) throw new Error(`No Launch item ${name}`);
    return `[${name}](tuesday://item/${id})`;
  };
  const folder = await call("folders.create", { workspaceId, name: "Launch" });
  return call("docs.create", {
    workspaceId, folderId: folder.id, title: "Field Notes 2.0 launch plan",
    body: [
      "## Goal",
      "",
      "Ship Field Notes 2.0 to everyone on launch day, with sync that never loses a note and a story the press can tell in one line.",
      "",
      "## Before launch",
      "",
      `- ${link("Fix notebook sync conflicts")}: the one blocker. Theo pairs with the server team this week.`,
      `- ${link("Load test the export service")} at three times beta traffic.`,
      `- ${link("Finalize pricing page copy")} and ${link("Press kit: screenshots and logo pack")}.`,
      `- ${link("App Store listing and release notes")}, with the new editor in the first screenshot.`,
      "",
      "## Launch day",
      "",
      `- ${link("Confirm the launch-day support rota")}: two people on chat from 8:00 to 20:00.`,
      `- ${link("Launch-day blog post")} goes out at 9:00, the newsletter at 10:00.`,
      `- ${link("Product Hunt launch prep")}: Maya posts, everyone answers comments.`,
      "",
      "## What we measure",
      "",
      "Sign-ups in the first week, sync errors per thousand notes, and how many beta testers move to the Team plan.",
    ].join("\n"),
  });
}

// ---------------------------------------------------------------------------------------------------------------
// A second workspace so the sidebar reads like a real team.

async function buildOperations(call: Call, people: Record<P, string>) {
  const ws = await call("workspaces.create", { name: "Operations", icon: "briefcase", color: "teal" });
  const hiring = await call("boards.create", { workspaceId: ws.id, name: "Hiring", icon: "users", color: "teal" });
  const hcol = (title: string) => itemColumn(hiring, title);
  await call("groups.update", { groupId: hiring.groups[0]!.id, name: "Open roles", color: "teal" });
  for (const [name, owner, st, due] of [
    ["Senior iOS engineer", "theo", "In Progress", 14],
    ["Support lead", "maya", "Stuck", 30],
    ["Product designer (contract)", "priya", "Done", -3],
  ] as const) {
    await call("items.create", {
      boardId: hiring.id, groupId: hiring.groups[0]!.id, name,
      values: { [hcol("Owner").id]: [people[owner]], [hcol("Status").id]: labelId(hcol("Status"), st), [hcol("Due date").id]: { date: day(due) } },
    });
  }
  await call("boards.create", { workspaceId: ws.id, name: "Vendors and tools", icon: "wallet", color: "indigo" });
}

// ---------------------------------------------------------------------------------------------------------------
// Maya's second team, Side Project: one board with two items due this week, so My Work tags items with two teams.

async function buildSideProject(mayaId: string) {
  const accountId = randomUUID();
  const now = new Date();
  await db.insert(organization).values({ id: accountId, name: "Side Project", slug: SIDE_SLUG, createdAt: now });
  await db.insert(member).values({ id: randomUUID(), organizationId: accountId, userId: mayaId, role: "owner", createdAt: now });
  const call = caller(accountId, mayaId, "owner");
  await call("settings.setTimeZone", { timeZone });
  const ws = await call("workspaces.create", { name: "Side", icon: "sparkles", color: "pink" });
  // Owner (People) and Due date (Date) come with the board.
  const site = await call("boards.create", { workspaceId: ws.id, name: "Website", icon: "globe", color: "pink" });
  const col = (title: string) => itemColumn(site, title);
  for (const [name, due] of [["Rewrite the pricing page", 0], ["Fix the contact form", 1]] as const) {
    await call("items.create", {
      boardId: site.id, groupId: site.groups[0]!.id, name,
      values: { [col("Owner").id]: [mayaId], [col("Status").id]: labelId(col("Status"), "In Progress"), [col("Due date").id]: { date: day(due) } },
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Sales: a pipeline board fed by Maya's mailbox. The board, its items and rules go through actions; the mailbox, its
// emails (with the AI's labels), the rules' runs and Maya's Inbox entries are written directly with fixed texts, so no
// AI or mail connection is used and every capture shows the same thing. The mailbox's password is the app's stand-in
// Google's (TUESDAY_E2E=1, the capture server), so a check of the mailbox there succeeds and it stays healthy.

const MAILBOX = "maya@lumenstudio.test";
const MAILBOX_NAME = "Maya Okafor";
const SALES_STATUSES = [["New reply", "blue"], ["Talking", "orange"], ["Demo booked", "purple"], ["Won", "green"]] as const;
type SalesStatus = (typeof SALES_STATUSES)[number][0];

/** AES-256-GCM as the app stores mailbox passwords (packages/core/src/ai/crypto.ts): iv | tag | ciphertext, base64. */
function encryptSecret(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(secret, "base64"), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

interface Contact { name: string; title: string; email: string; company: string }
interface Reply { minutesAgo: number; body: string; label: ReplyLabel; reason: string; followUpOn?: string; cc?: { address: string; name: string }[] }
interface SalesThread {
  /** Minutes ago the campaign's first email went out. */
  sentMinutesAgo: number;
  subject: string;
  pitch: string;
  reply: Reply;
  /** Maya's answer from Tuesday. */
  answer?: { minutesAgo: number; body: string };
}
interface SalesItem {
  contact: Contact;
  group: "new" | "talking" | "won";
  status: SalesStatus;
  /** The Status it had before a rule changed it. */
  startsAs?: SalesStatus;
  owner: P;
  campaign: string;
  deal: number;
  followUp?: string;
  thread?: SalesThread;
  /** Made by the new-lead rule from its reply (the rule's run and, for the newest, Maya's Inbox entry). */
  lead?: true;
}

const HOUR = 60;
/** This morning's replies summary: 10 to 15 minutes ago, on a five-minute mark. The rule runs daily at that time. */
const SUMMARY_AT = new Date(Math.floor((Date.now() - 10 * 60_000) / 300_000) * 300_000);
const SUMMARY_TIME = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(SUMMARY_AT);
const firstName = (c: Contact) => c.name.split(" ")[0]!;
/** The next given weekday (1 Monday … 7 Sunday) after today, as an ISO day. */
const nextWeekday = (weekday: number) => {
  const today = new Date(`${todayIso}T12:00:00Z`).getUTCDay() || 7;
  return day(((weekday - today + 6) % 7) + 1);
};
/** "Ask me again in March": the coming 2 March. */
const nextMarch = () => `${Number(todayIso.slice(0, 4)) + (Number(todayIso.slice(5, 7)) >= 3 ? 1 : 0)}-03-02`;

const pitch = (c: Contact, line: string) =>
  `Hi ${firstName(c)},\n\n${line} Field Notes keeps them in one place every shift can search, online or off.\n\nWould a short look be useful?\n\nMaya Okafor\nLumen Studio`;

const SALES: SalesItem[] = [
  {
    contact: { name: "Dana Reyes", title: "Owner", email: "dana@juniperbakehouse.test", company: "Juniper Bakehouse" },
    group: "new", status: "Talking", startsAs: "New reply", owner: "maya", campaign: "Multi-site shops", deal: 2160, followUp: day(1),
    thread: {
      sentMinutesAgo: 2 * 24 * HOUR + 5 * HOUR, subject: "Recipes every shop can find",
      pitch: "Running more than one shop means recipes, supplier notes and opening checklists end up in a dozen places.",
      reply: {
        minutesAgo: 26, label: "hot", reason: "Asks for pricing for 3 locations",
        body: "Hi Maya,\n\nThis is timely. We just opened our third shop and the recipe binders are a mess. Could you send pricing for our three locations? If it fits, we'd like to start in January.\n\nDana",
      },
    },
  },
  {
    contact: { name: "Omar Haddad", title: "Practice manager", email: "omar@brightlanedental.test", company: "Brightlane Dental" },
    group: "new", status: "New reply", owner: "maya", campaign: "Clinics", deal: 1440, followUp: nextWeekday(4), lead: true,
    thread: {
      sentMinutesAgo: 3 * 24 * HOUR, subject: "Front desk notes in one place",
      pitch: "Front desk teams keep patient-flow tips, supplier numbers and opening routines in notebooks and chat threads.",
      reply: {
        minutesAgo: 41, label: "hot", reason: "Asks for a call on Thursday", followUpOn: nextWeekday(4),
        body: "Maya, we've been looking for exactly this for our front desk team. Can we do a call on Thursday? Any time after 2pm works.\n\nOmar",
      },
    },
  },
  {
    contact: { name: "Lena Park", title: "Studio director", email: "lena@harborpine.test", company: "Harbor & Pine Interiors" },
    group: "new", status: "New reply", owner: "sam", campaign: "Studios", deal: 960,
    thread: {
      sentMinutesAgo: 2 * 24 * HOUR + 2 * HOUR, subject: "Site visit notes, even offline",
      pitch: "Design studios collect measurements, client wishes and supplier quotes on every site visit.",
      reply: {
        minutesAgo: 3 * HOUR, label: "question", reason: "Asks whether notes work offline on site visits",
        body: "Hi Maya,\n\nQuick question before I pass this on: do notes work offline? We're often on site visits with no signal.\n\nThanks,\nLena",
      },
    },
  },
  {
    contact: { name: "Ravi Menon", title: "Fleet manager", email: "ravi@kestrellogistics.test", company: "Kestrel Logistics" },
    group: "new", status: "New reply", owner: "maya", campaign: "Multi-site shops", deal: 3600, lead: true,
    thread: {
      sentMinutesAgo: 2 * 24 * HOUR + 7 * HOUR, subject: "Depot handovers without the paperwork",
      pitch: "Depots pass routes, gate codes and handover notes along on paper and in group chats.",
      reply: {
        minutesAgo: 9 * HOUR, label: "referral", reason: "Points to Ana Silva, their operations lead",
        cc: [{ address: "ana@kestrellogistics.test", name: "Ana Silva" }],
        body: "Thanks Maya. This isn't my area, but Ana Silva runs operations and has been asking for something like this. I've copied her in.\n\nRavi",
      },
    },
  },
  {
    contact: { name: "Greta Holm", title: "Founder", email: "greta@fernwayyoga.test", company: "Fernway Yoga" },
    group: "new", status: "New reply", owner: "maya", campaign: "Studios", deal: 720, followUp: nextMarch(), lead: true,
    thread: {
      sentMinutesAgo: 3 * 24 * HOUR + 4 * HOUR, subject: "Class notes your teachers can share",
      pitch: "Studios keep class plans, cover notes and member requests spread across phones and paper.",
      reply: {
        minutesAgo: 20 * HOUR, label: "not_now", reason: "Opening a second studio; ask again in March", followUpOn: nextMarch(),
        body: "Hi Maya,\n\nIt looks good, but we're opening a second studio and I can't take on anything new before the new year. Ask me again in March?\n\nGreta",
      },
    },
  },
  {
    contact: { name: "Tom Becker", title: "Clinic manager", email: "tom@oakridgevet.test", company: "Oakridge Vet Clinic" },
    group: "talking", status: "Demo booked", owner: "maya", campaign: "Clinics", deal: 2880, followUp: nextWeekday(2),
    thread: {
      sentMinutesAgo: 6 * 24 * HOUR, subject: "Shift handovers your vets can search",
      pitch: "Clinics hand over patient notes, supplier orders and on-call routines between shifts.",
      reply: {
        minutesAgo: 3 * 24 * HOUR + 3 * HOUR, label: "hot", reason: "Wants a demo for both clinics",
        body: "Hi Maya,\n\nWe run two clinics and handovers are our weak spot. Could you show us both teams' setup in a demo?\n\nTom",
      },
      answer: {
        minutesAgo: 3 * 24 * HOUR + HOUR,
        body: "Hi Tom,\n\nGreat to hear. I've sent an invite for Tuesday at 11. I'll show shift handovers and how it works offline.\n\nMaya",
      },
    },
  },
  {
    contact: { name: "Nadia Rossi", title: "Head of operations", email: "nadia@summitclimbing.test", company: "Summit Climbing Co." },
    group: "talking", status: "Talking", owner: "sam", campaign: "Studios", deal: 1680, followUp: day(2),
  },
  {
    contact: { name: "Elif Kaya", title: "Owner", email: "elif@larkspurflorists.test", company: "Larkspur Florists" },
    group: "won", status: "Won", owner: "maya", campaign: "Multi-site shops", deal: 1200,
  },
];

/** Replies from people on no board: kept without an item, each with the campaign email it answers. */
const KEPT: { contact: Contact; subject: string; pitch: string; sentMinutesAgo: number; reply: Reply }[] = [
  {
    contact: { name: "Paul Grant", title: "General manager", email: "paul@ashfordhotels.test", company: "Ashford Hotels" },
    subject: "Housekeeping notes in one place", pitch: "Hotels pass room notes, guest requests and supplier numbers between shifts.", sentMinutesAgo: 2 * 24 * HOUR,
    reply: { minutesAgo: 2 * HOUR, label: "not_interested", reason: "Already uses another notes app", body: "Thanks, but we rolled out another notes app across our hotels last spring. Not looking to change.\n\nPaul" },
  },
  {
    contact: { name: "Mia Torres", title: "Co-founder", email: "mia@quillandco.test", company: "Quill & Co." },
    subject: "Shop notes every shift can find", pitch: "Stationery shops keep stock notes and customer orders in too many places.", sentMinutesAgo: 2 * 24 * HOUR + 3 * HOUR,
    reply: { minutesAgo: 6 * HOUR, label: "not_interested", reason: "No budget until next year", body: "Hi Maya, it looks nice, but there's no budget for new tools until next year. Sorry!\n\nMia" },
  },
  {
    contact: { name: "Ben Ortiz", title: "Owner", email: "ben@ridgewaybuilders.test", company: "Ridgeway Builders" },
    subject: "Site notes your crew can search", pitch: "Building crews pass measurements, orders and snag lists around on paper.", sentMinutesAgo: 2 * 24 * HOUR + 6 * HOUR,
    reply: { minutesAgo: 14 * HOUR, label: "not_interested", reason: "Team of two, doesn't need it", body: "We're a team of two and a whiteboard does the job. Thanks anyway.\n\nBen" },
  },
  {
    contact: { name: "Sara Lind", title: "Office manager", email: "sara@northgatelaw.test", company: "Northgate Law" },
    subject: "Case notes the whole office can find", pitch: "Small practices keep client notes and deadlines in shared drives nobody can search.", sentMinutesAgo: 2 * 24 * HOUR + HOUR,
    reply: { minutesAgo: 4 * HOUR, label: "out_of_office", reason: "Away until 5 January", body: "I'm out of the office until 5 January with limited access to email. For anything urgent, call the front desk.\n\nSara Lind" },
  },
  {
    contact: { name: "Jonas Weber", title: "Store manager", email: "jonas@alderbikes.test", company: "Alder Bikes" },
    subject: "Workshop notes your mechanics can share", pitch: "Bike workshops keep repair notes and parts orders on clipboards.", sentMinutesAgo: 2 * 24 * HOUR + 4 * HOUR,
    reply: { minutesAgo: 17 * HOUR, label: "out_of_office", reason: "Out until Monday", body: "Thanks for your message. I'm out until Monday and will reply when I'm back.\n\nJonas" },
  },
];

async function buildSales(call: Call, people: Record<P, string>, workspaceId: string, accountId: string, launchBoardId: string) {
  let board = await call("boards.create", {
    workspaceId, name: "Sales pipeline", icon: "trending-up", color: "teal", description: "Leads from Maya's cold email, from the first reply to won.",
  });
  const [first] = board.groups;
  await call("groups.update", { groupId: first!.id, name: "New replies", color: "teal" });
  const talking = await call("groups.create", { boardId: board.id, name: "In conversation", color: "orange" });
  const won = await call("groups.create", { boardId: board.id, name: "Won", color: "green" });
  const groupIds = { new: first!.id, talking: talking.id, won: won.id };

  // Items are companies. Item columns: Status (the pipeline's stages), Owner, Campaign, Follow up and Deal. Contacts
  // (subitems): Email, Title and LinkedIn.
  await call("columns.delete", { columnId: itemColumn(board, "Due date").id });
  await call("columns.delete", { columnId: itemColumn(board, "Priority").id });
  for (const title of ["Owner", "Status", "Due date"]) await call("columns.delete", { columnId: subitemColumn(board, title).id });
  const stages: Label[] = SALES_STATUSES.map(([name, color]) => ({ id: randomUUID(), name, color }));
  await call("columns.update", { columnId: itemColumn(board, "Status").id, settings: { labels: stages, doneLabelIds: [stages[3]!.id], doneLabelId: null } });
  await call("columns.create", { boardId: board.id, type: "text", title: "Campaign" });
  await call("columns.create", { boardId: board.id, type: "date", title: "Follow up" });
  await call("columns.create", { boardId: board.id, type: "numbers", title: "Deal", settings: { unit: "$", unitPosition: "left", summary: "sum" } });
  await call("columns.create", { boardId: board.id, scope: "subitem", type: "email", title: "Email" });
  await call("columns.create", { boardId: board.id, scope: "subitem", type: "text", title: "Title" });
  await call("columns.create", { boardId: board.id, scope: "subitem", type: "link", title: "LinkedIn" });
  board = await call("boards.get", { boardId: board.id });
  const layout: [title: string, width: number][] = [["Status", 140], ["Owner", 100], ["Campaign", 170], ["Follow up", 130], ["Deal", 110]];
  for (const [i, [title, width]] of layout.entries()) await call("columns.update", { columnId: itemColumn(board, title).id, position: i + 1, settings: { width } });
  board = await call("boards.get", { boardId: board.id });
  const col = (title: string) => itemColumn(board, title);
  const sub = (title: string) => subitemColumn(board, title);
  const stage = (name: SalesStatus) => labelId(col("Status"), name);

  // The mailbox works with Sales pipeline and Launch; new people go to Sales pipeline.
  const connectedAt = new Date(Date.now() - 8 * 24 * 3_600_000);
  const [box] = await db.insert(schema.mailboxes).values({
    accountId, boardId: board.id, address: MAILBOX, name: MAILBOX_NAME, signature: "Maya Okafor\nLumen Studio",
    secret: encryptSecret(TEST_APP_PASSWORD, TEST_MAIL_SECRET), status: "active", lastSyncedAt: new Date(), cursor: { uidValidity: "1", lastUid: 0 },
    connectedBy: people.maya, createdAt: connectedAt,
  }).returning({ id: schema.mailboxes.id });
  const mailboxId = box!.id;
  await db.insert(schema.mailboxBoards).values([
    { accountId, mailboxId, boardId: board.id, isDefault: false },
    { accountId, mailboxId, boardId: launchBoardId, isDefault: false },
  ]);
  await call("mailboxes.setBoardDefault", { boardId: board.id, mailboxId });
  await call("mailboxes.setBoardDefault", { boardId: launchBoardId, mailboxId });

  // The rules: the "Leads from cold email replies" recipe's two (no sender lookup), and hot replies move to Talking.
  const shape: BoardShape = {
    id: board.id, name: board.name, groups: board.groups.map((g) => ({ id: g.id, name: g.name })), members: [],
    columns: board.columns.map((c) => ({ id: c.id, title: c.title, type: c.type, scope: c.scope, settings: c.settings })),
  };
  const lb = leadBoard(shape);
  const [leadRule, summaryRule] = leadRules(shape, {
    groupId: groupIds.new, notify: people.maya, leadLabel: stage("New reply"), summaryTime: SUMMARY_TIME,
    contactEmailId: lb.contactEmail!.id, linkedinId: lb.linkedin?.id, campaignId: lb.campaign?.id, followUpId: lb.followUp?.id,
  });
  const lead = await call("automations.create", { boardId: board.id, ...leadRule! } as ActionInput<"automations.create">);
  const summary = await call("automations.create", { boardId: board.id, ...summaryRule! } as ActionInput<"automations.create">);
  const hot = await call("automations.create", {
    boardId: board.id, name: "Hot replies move to Talking",
    trigger: { type: "email_received" },
    conditions: [{ field: "reply.label", op: "is", value: "hot" }],
    actions: [{ type: "set_column", columnId: col("Status").id, value: stage("Talking") }],
  });
  /** What a rule does, as the rule (an automation acting for Maya, who made it). */
  const asRule = (automationId: string): Call => (name, input) =>
    runAction({ db, bus, storage }, { name, input, accountId, actor: { userId: people.maya, role: roleFromMemberRole("owner"), via: "automation", automationId, depth: 1 } }) as never;

  // Items, each with its contact. A lead is made by the new-lead rule as the recipe sets it up (New reply, Follow up, Owner,
  // the contact's Email; named by the company, as the recipe's {lookup.company | sender.name} reads it); Maya fills in the rest.
  const made: Record<string, { itemId: string; contactId: string }> = {};
  for (const s of SALES) {
    const c = s.contact;
    const values: Record<string, unknown> = { [col("Owner").id]: [people[s.owner]], [col("Status").id]: stage(s.startsAs ?? s.status) };
    if (s.followUp) values[col("Follow up").id] = { date: s.followUp };
    const rest: Record<string, unknown> = { [col("Campaign").id]: s.campaign, [col("Deal").id]: s.deal };
    const by = s.lead ? asRule(lead.id) : call;
    const item = await by("items.create", { boardId: board.id, groupId: groupIds[s.group], name: c.company, values: s.lead ? values : { ...values, ...rest } });
    const contact = await by("items.create", { boardId: board.id, parentId: item.id, name: c.name, values: { [sub("Email").id]: c.email } });
    await call("items.update", { itemId: contact.id, values: { [sub("Title").id]: c.title, [sub("LinkedIn").id]: { url: `https://linkedin.test/in/${c.name.toLowerCase().replace(/\s+/g, "-")}` } } });
    if (s.lead) await call("items.update", { itemId: item.id, values: rest });
    made[c.name] = { itemId: item.id, contactId: contact.id };
  }
  // A hot reply moved its item to Talking.
  for (const s of SALES.filter((x) => x.startsAs)) {
    await asRule(hot.id)("items.update", { itemId: made[s.contact.name]!.itemId, values: { [col("Status").id]: stage(s.status) } });
  }

  return { board, mailboxId, made, rules: { lead, summary, hot } };
}

/** The sales emails, the rules' runs and Maya's three Inbox entries, at fixed times before now. */
async function addSalesMail(accountId: string, mayaId: string, sales: Awaited<ReturnType<typeof buildSales>>) {
  const now = Date.now();
  const ago = (minutes: number) => new Date(now - minutes * 60_000);
  const boardId = sales.board.id;
  const { mailboxId } = sales;
  const me = { address: MAILBOX, name: MAILBOX_NAME };
  const hex = () => randomBytes(8).toString("hex");

  /** The campaign's email, the person's labelled reply and Maya's answer. Returns the reply's row and Message-ID. */
  async function thread(c: Contact, t: { subject: string; pitch: string; sentMinutesAgo: number; reply: Reply; answer?: { minutesAgo: number; body: string } }, owner: { itemId: string; contactId: string } | null) {
    const threadKey = hex();
    const domain = c.email.split("@")[1]!;
    const base = { accountId, mailboxId, mailboxAddress: MAILBOX, boardId, itemId: owner?.itemId ?? null, contactItemId: owner?.contactId ?? null, threadKey };
    const outId = `<${randomUUID()}@lumenstudio.test>`;
    const replyId = `<${randomUUID()}@${domain}>`;
    const sent = ago(t.sentMinutesAgo);
    await db.insert(schema.emailMessages).values({
      ...base, messageId: outId, direction: "out", fromAddress: me.address, fromName: me.name, to: [{ address: c.email, name: c.name }],
      subject: t.subject, bodyText: pitch(c, t.pitch), sentAt: sent, status: "sent", createdAt: new Date(sent.getTime() + 60_000),
    });
    const at = ago(t.reply.minutesAgo);
    const [row] = await db.insert(schema.emailMessages).values({
      ...base, messageId: replyId, inReplyTo: outId, references: [outId], direction: "in", fromAddress: c.email, fromName: c.name,
      to: [me], cc: t.reply.cc ?? [], subject: `Re: ${t.subject}`, bodyText: t.reply.body, sentAt: at, status: "received",
      label: t.reply.label, labelReason: t.reply.reason, labelSource: "ai", labelledAt: new Date(at.getTime() + 60_000),
      followUpOn: t.reply.followUpOn ?? null, createdAt: new Date(at.getTime() + 30_000),
    }).returning({ id: schema.emailMessages.id });
    if (t.answer) {
      const answered = ago(t.answer.minutesAgo);
      await db.insert(schema.emailMessages).values({
        ...base, messageId: `<${randomUUID()}@lumenstudio.test>`, inReplyTo: replyId, references: [outId, replyId], direction: "out",
        fromAddress: me.address, fromName: me.name, to: [{ address: c.email, name: c.name }], subject: `Re: ${t.subject}`, bodyText: t.answer.body,
        sentAt: answered, status: "sent", sentBy: mayaId, createdAt: answered,
      });
    }
    return { rowId: row!.id, messageId: replyId, threadKey, at };
  }

  const reading = (r: Reply) => ({ label: r.label, reason: r.reason, followUp: r.followUpOn ?? null });
  const runs: (typeof schema.automationRuns.$inferInsert)[] = [];
  const run = (automationId: string, at: Date, rest: Omit<typeof schema.automationRuns.$inferInsert, "accountId" | "automationId" | "startedAt" | "finishedAt">) =>
    runs.push({ accountId, automationId, startedAt: at, finishedAt: new Date(at.getTime() + 1_500), ...rest });
  const notes: (typeof schema.notifications.$inferInsert)[] = [];

  for (const s of SALES) {
    if (!s.thread) continue;
    const owner = sales.made[s.contact.name]!;
    const r = await thread(s.contact, s.thread, owner);
    const from = { address: s.contact.email, name: s.contact.name };
    const ran = new Date(r.at.getTime() + 75_000);
    if (s.lead) {
      // A reply kept from someone on no board: the new-lead rule made the item, and the thread moved onto it.
      run(sales.rules.lead.id, ran, {
        itemId: owner.itemId, status: "succeeded",
        event: { type: "email.unknown_sender", payload: { boardId, mailboxId, mailbox: MAILBOX, messageId: r.messageId, threadId: r.threadKey, uid: 0, from, subject: `Re: ${s.thread.subject}`, date: r.at.toISOString(), reply: reading(s.thread.reply) } },
        steps: [{ type: "create_item", ok: true }, { type: "create_subitem", ok: true }, { type: "notify", ok: true }],
      });
    } else {
      // A reply on an item: the board's reply rule runs whatever the label; its condition decides.
      const met = s.thread.reply.label === "hot";
      run(sales.rules.hot.id, ran, {
        itemId: owner.itemId, status: met ? "succeeded" : "skipped", reason: met ? null : "conditions_not_met",
        event: { type: "email.received", payload: { boardId, itemId: owner.itemId, messageId: r.rowId, from, subject: `Re: ${s.thread.subject}`, mailbox: MAILBOX, reply: reading(s.thread.reply) } },
        steps: met ? [{ type: "set_column", ok: true }] : [],
      });
    }
  }
  for (const k of KEPT) {
    const r = await thread(k.contact, k, null);
    run(sales.rules.lead.id, new Date(r.at.getTime() + 75_000), {
      itemId: null, status: "skipped", reason: "conditions_not_met",
      event: { type: "email.unknown_sender", payload: { boardId, mailboxId, mailbox: MAILBOX, messageId: r.messageId, threadId: r.threadKey, uid: 0, from: { address: k.contact.email, name: k.contact.name }, subject: `Re: ${k.subject}`, date: r.at.toISOString(), reply: reading(k.reply) } },
      steps: [],
    });
  }

  // The daily summary ran each of the last three days; Maya's Inbox keeps this morning's. It counts the replies of the
  // 24 hours before it, as the app would write it.
  const summaryAt = SUMMARY_AT;
  const latest = [...SALES.flatMap((s) => (s.thread ? [s.thread.reply] : [])), ...KEPT.map((k) => k.reply)]
    .filter((r) => { const at = ago(r.minutesAgo).getTime(); return at < summaryAt.getTime() && at >= summaryAt.getTime() - 24 * 3_600_000; });
  const counts: Partial<Record<ReplyLabel, number>> = {};
  for (const r of latest) counts[r.label] = (counts[r.label] ?? 0) + 1;
  const reasons = latest.filter((r) => r.label === "not_interested").sort((a, b) => a.minutesAgo - b.minutesAgo).map((r) => r.reason);
  for (const daysAgo of [2, 1, 0]) {
    const at = new Date(summaryAt.getTime() - daysAgo * 24 * 3_600_000);
    run(sales.rules.summary.id, at, {
      itemId: null, status: "succeeded", event: { type: "schedule.due", payload: { boardId, at: at.toISOString() } }, steps: [{ type: "reply_summary", ok: true }],
    });
  }
  notes.push({
    accountId, userId: mayaId, kind: "summary", itemId: null, actorId: null, createdAt: summaryAt,
    summary: summaryText(sales.board.name, counts, reasons),
    meta: { boardId, from: new Date(summaryAt.getTime() - 24 * 3_600_000).toISOString(), to: summaryAt.toISOString() },
  });
  // The hot reply on Dana's item, and the newest lead.
  const dana = SALES.find((s) => s.contact.name === "Dana Reyes")!;
  notes.push({
    accountId, userId: mayaId, kind: "email", itemId: sales.made["Dana Reyes"]!.itemId, actorId: null, createdAt: ago(dana.thread!.reply.minutesAgo - 1),
    summary: `Hot · ${dana.contact.name}: ${dana.thread!.reply.reason}`,
  });
  const omar = SALES.find((s) => s.contact.name === "Omar Haddad")!;
  notes.push({
    accountId, userId: mayaId, kind: "automation", itemId: sales.made["Omar Haddad"]!.itemId, actorId: mayaId, createdAt: ago(omar.thread!.reply.minutesAgo - 1),
    summary: `New lead: ${omar.contact.company} replied. ${omar.thread!.reply.reason} · ${sales.rules.lead.sentence}`,
  });

  await db.insert(schema.automationRuns).values(runs);
  await db.insert(schema.notifications).values(notes);
  // The rules were set up when the mailbox was connected, before their runs.
  await db.$client.query("update automations set created_at = $2, updated_at = $2 where account_id = $1 and board_id = $3", [accountId, ago(8 * 24 * HOUR - 30), boardId]);
}

// ---------------------------------------------------------------------------------------------------------------

try {
  await wipe();
  const { accountId, ids: people } = await insertPeople();
  await buildSideProject(people.maya);
  const maya = caller(accountId, people.maya, "owner");
  const as = (p: P, via: Via = "ui") => (p === "maya" && via === "ui" ? maya : caller(accountId, people[p], p === "maya" ? "owner" : "member", via));

  await maya("settings.setTimeZone", { timeZone });
  const studio = await maya("workspaces.create", { name: "Studio", icon: "sparkles", color: "blue" });
  const launch = await buildLaunch(maya, people, studio.id);
  const content = await buildContentCalendar(maya, people, studio.id);
  await buildOperations(maya, people);
  await buildLaunchDoc(maya, studio.id, launch.ids);

  await addLaunchHistory(as, launch.board, people, launch.ids, launch.all, people.maya);

  const form = await buildLaunchForm(maya, launch.board, launch.groups.nextUp);
  await buildLaunchRules(maya, launch.board, launch.groups, form.id, people.maya);

  // Give the Done rule runs for its history: three people finish work and the rule moves each item to Done.
  const status = itemColumn(launch.board, "Status");
  const lc = (title: string) => itemColumn(launch.board, title);
  const finished: [name: string, by: P, due: number, priority: string, budget: number, tag: string][] = [
    ["Order launch swag for the team", "sam", -3, "Low", 350, "Community"],
    ["Book the webinar platform", "maya", -2, "Medium", 200, "Events"],
    ["Book the launch-day photographer", "priya", -1, "Medium", 900, "Press"],
  ];
  for (const [name, by, due, priority, budget, tag] of finished) {
    const it = await maya("items.create", {
      boardId: launch.board.id, groupId: launch.groups.thisWeek, name,
      values: {
        [lc("Owner").id]: [people[by]], [status.id]: labelId(status, "In Progress"), [lc("Due date").id]: { date: day(due) },
        [lc("Priority").id]: labelId(lc("Priority"), priority), [lc("Budget").id]: budget, [lc("Tags").id]: [tag],
      },
    });
    await as(by)("items.update", { itemId: it.id, values: { [status.id]: labelId(status, "Done") } });
    const ran = await runJobs({ db, bus }, { accountId, limit: 20, deadlineMs: 10_000, maintenance: false });
    if (ran.succeeded < 1) console.warn(`The Done rule didn't run for ${name}:`, ran);
  }

  // Everything above happened in a few seconds; spread it over the last two days (newest stays newest), so the
  // activity log, updates, Inbox and run history read "2h ago", not "just now" on every line.
  for (const [table, column] of [["activity", "created_at"], ["comments", "created_at"], ["notifications", "created_at"], ["automation_runs", "started_at"]] as const) {
    await db.$client.query(
      `with ranked as (select id, row_number() over (order by ${column} desc, id) as n from ${table} where account_id = $1)
       update ${table} t set ${column} = t.${column} - (ranked.n * interval '47 minutes')${table === "automation_runs" ? ", finished_at = t.finished_at - (ranked.n * interval '47 minutes')" : ""}
       from ranked where t.id = ranked.id`,
      [accountId],
    );
  }

  // The sales board, after the spread: its emails, runs and Inbox entries have fixed times of their own. What making the
  // board wrote to the log and the Inbox goes before everything else, so the other screens' recent activity stays as it was.
  const salesFrom = new Date();
  const sales = await buildSales(maya, people, studio.id, accountId, launch.board.id);
  const salesTo = new Date();
  for (const table of ["activity", "notifications"] as const) {
    await db.$client.query(
      `update ${table} t set created_at = (select min(created_at) from ${table} where account_id = $1 and created_at < $2) - interval '1 hour' - ($3::timestamptz - t.created_at)
       where t.account_id = $1 and t.created_at >= $2`,
      [accountId, salesFrom, salesTo],
    );
  }
  await addSalesMail(accountId, people.maya, sales);

  console.log(`Seeded ${dbName} (time zone ${timeZone}, today ${todayIso}).`);
  console.log(`Sign in as maya@${EMAIL_DOMAIN}`);
  console.log(`DEMO_LAUNCH_BOARD=${launch.board.id}`);
  console.log(`DEMO_CONTENT_BOARD=${content.id}`);
  console.log(`DEMO_SALES_BOARD=${sales.board.id}`);
  console.log(`DEMO_FORM_TOKEN=${form.token}`);
} catch (err) {
  console.error(err instanceof Error ? err.stack ?? err.message : err);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
