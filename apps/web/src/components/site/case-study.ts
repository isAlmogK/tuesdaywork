import type { LabelColor } from "@/columns/shared/label-colors";
import { CASE_STUDY_PATH } from "@/lib/site-paths";
import { boardTotal } from "./case-study-logic";
import { SECTIONS } from "./content";
import type { SalesLabel } from "./demos/sales-replies-logic";

/**
 * "We run DogBase on Tuesday": the landing page's section (case-study-section.tsx) and its page (/customers/dogbase).
 * DogBase is the owner's other company, said openly, never dressed as an outside customer. Five stories, each a problem
 * (written generally, never as DogBase's past), how DogBase set it up and a picture of it working. Every setup fact,
 * board and form name was checked in the live team on 17 December 2026; nothing else about DogBase is claimed. Nothing
 * was measured, so there are no times, shares or results. Pictures use invented values, each labelled as a sample.
 */

/** The app's five statuses, then the labels DogBase's boards have of their own (Demo Request, the custom-work form's board, Sales Pipeline). */
export const CASE_STATUSES = ["To Do", "In Progress", "Stuck", "Backlog", "Done", "Waiting", "Incoming", "In Discussion"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const STATUS_COLORS: Record<CaseStatus, LabelColor> = {
  "To Do": "blue", "In Progress": "orange", Stuck: "red", Backlog: "gray", Done: "green", Waiting: "blue", Incoming: "blue", "In Discussion": "red",
};

/** The only board and form names the owner cleared for the site. */
export const ALLOWED_NAMES = [
  "Sales Pipeline", "Demo Request", "Custom Type Intake Form", "Customer Testimonial", "Community Events", "K9 Links",
  "Blog Content Planning", "Conferences", "Eng Board", "Roadmap",
] as const;
type Name = (typeof ALLOWED_NAMES)[number];

/** The team's workspaces and boards, for the one line that keeps the scale. */
const WORKSPACES = [
  { name: "Operations", boards: 6 }, { name: "Sales", boards: 4 }, { name: "Engineering", boards: 2 },
  { name: "Marketing", boards: 10 }, { name: "Product", boards: 7 },
] as const;

export type StoryId = "demo" | "replies" | "marketing" | "pagetrail" | "engineering";

/** A sample row on a board. Cells are extra columns, shown when the picture has room. */
export interface CaseRow {
  board: Name;
  group: string;
  item: string;
  status?: CaseStatus;
  cells?: readonly string[];
  byClaude?: boolean;
  /** Subitems done of all: the rolled-up progress. */
  progress?: readonly [number, number];
}

export interface Story {
  id: StoryId;
  /** The tab and the page section's title. */
  title: string;
  /** Where it lives in the team. */
  workspace: string;
  /** One sentence, about anyone. */
  problem: string;
  setup: readonly string[];
  byHand: readonly string[];
  /** The boards and forms the story names. */
  names: readonly Name[];
  link?: { label: string; href: string };
  picture: {
    /** The label on the picture's invented values. */
    sample: string;
    rows: readonly CaseRow[];
    /** Headers for the rows' extra cells. */
    cellHeads?: readonly string[];
    form?: { title: string; fields: readonly { label: string; value: string }[]; more: string; after: string };
    reply?: { body: string; label: SalesLabel; reason: string; mailboxes: number };
    forms?: readonly { name: Name; asks: string; then: string }[];
    calendar?: { board: Name; events: readonly { name: string; day: number }[] };
    doc?: { title: string; pages: readonly { name: string; read: number }[]; alert: { from: string; text: string } };
    /** Captions over each part of the picture, in order. */
    captions: readonly string[];
  };
}

const MAILBOXES = 3;
const maker = "Almog Koren";
const owner = `DogBase is another company by ${maker}, who makes Tuesday.`;
const BY_CLAUDE = "By Claude";
const DEMO_NAME = "Jordan Lee";
const DEMO_GOAL = "Training records in one place";

const STORIES: readonly Story[] = [
  {
    id: "demo",
    title: "A demo request becomes a deal",
    workspace: "Sales",
    problem: "A demo request that lands in an inbox has to be read, answered and copied into the pipeline by hand.",
    setup: [
      "The demo button on dogbase.co opens a Tuesday form. It asks for name, role, work email, organization, number of K9s, what they use today and what they want to accomplish.",
      "After sending, the form passes them on to a calendar to pick a time.",
      "The answers become an item on Demo Request. A rule sets Status to Waiting, and another emails the team.",
      "When Status changes to Done, a rule moves the item to Sales Pipeline. Answers without a column there go with it as a comment.",
    ],
    byHand: ["Copying a request into the pipeline", "Telling the team a request came in", "Moving a deal to the next board"],
    names: ["Demo Request", "Sales Pipeline"],
    picture: {
      sample: "Sample answers",
      captions: ["The form", "On Demo Request", "On Sales Pipeline, once it's Done"],
      form: {
        title: "Book a demo",
        fields: [
          { label: "Name", value: DEMO_NAME },
          { label: "Organization", value: "Sample County K9" },
          { label: "Number of K9s", value: "6" },
          { label: "Goal", value: DEMO_GOAL },
        ],
        more: "And 3 more questions",
        after: "Then they pick a time on the calendar.",
      },
      rows: [
        { board: "Demo Request", group: "New requests", item: DEMO_NAME, status: "Waiting" },
        { board: "Sales Pipeline", group: "From demos", item: DEMO_NAME, cells: [DEMO_GOAL] },
      ],
      cellHeads: ["Goal"],
    },
  },
  {
    id: "replies",
    title: "Replies sort themselves",
    workspace: "Sales",
    problem: "Replies to cold email pile up in several mailboxes, and finding the interested ones means reading every one.",
    setup: [
      `${MAILBOXES} mailboxes are connected and feed Sales Pipeline.`,
      "AI reads each reply and gives it a label and a reason.",
      "A rule turns an interested reply to a cold email into a lead.",
      "Someone who says no is added for one last follow-up.",
      "A summary of the replies comes every day at 08:00.",
    ],
    byHand: ["Reading every reply to find the interested ones", "Adding leads to the pipeline"],
    names: ["Sales Pipeline"],
    picture: {
      sample: "Sample reply",
      captions: [`${MAILBOXES} mailboxes`, "Read by AI", "A lead on Sales Pipeline"],
      reply: { body: "Thanks for the email. This looks useful. Could we talk next week?", label: "hot", reason: "Asks for a call next week", mailboxes: MAILBOXES },
      rows: [{ board: "Sales Pipeline", group: "New leads", item: "Sample Dog Training", status: "In Discussion" }],
    },
  },
  {
    id: "marketing",
    title: "Marketing runs on forms",
    workspace: "Marketing",
    problem: "Testimonials, events and links arrive by email in pieces, and someone has to chase the missing parts.",
    setup: [
      "Customer Testimonial asks for the quote, a headshot and permission to use the logo in one go.",
      "On Community Events and K9 Links anyone can send in an event or a link. A rule emails the details, and Approved and Shared checkboxes on the boards track each one.",
      "And one for custom work: the Custom Type Intake Form asks which training type a customer needs, with files and how urgent it is. A rule emails the team and sets Status to Incoming.",
      "Events, Blog Content Planning and Conferences each have a calendar view. A conference also holds its costs and its after-action report as a doc.",
    ],
    byHand: ["Chasing a missing headshot or logo permission", "Retyping an event from an email", "Keeping a separate calendar"],
    names: ["Customer Testimonial", "Community Events", "K9 Links", "Custom Type Intake Form", "Blog Content Planning", "Conferences"],
    picture: {
      sample: "Sample events",
      captions: ["Four public forms", "Community Events, calendar view"],
      forms: [
        { name: "Customer Testimonial", asks: "Quote, headshot, logo permission", then: "One answer, nothing to chase" },
        { name: "Community Events", asks: "Dates, place, price, image", then: "Emailed, then Approved" },
        { name: "K9 Links", asks: "A link to share", then: "Approved, then Shared" },
        { name: "Custom Type Intake Form", asks: "Training type, records, urgency", then: "Emailed, Status Incoming" },
      ],
      calendar: {
        board: "Community Events",
        events: [{ name: "Trial day", day: 5 }, { name: "Meetup", day: 12 }, { name: "Seminar", day: 19 }],
      },
      rows: [],
    },
  },
  {
    id: "pagetrail",
    title: "Know when a document was read",
    workspace: "Sales",
    problem: "A document sent as an attachment gives no sign that anyone opened it, so follow-ups are guesses.",
    setup: [
      `Sales documents and white papers go out as Pagetrail links, not attachments. Pagetrail is also made by ${maker}.`,
      "Pagetrail shows which pages were read.",
      "When a visit ends, or a reader clicks the document's button, an automation posts it to the team's chat.",
      "Claude is connected to Pagetrail and Tuesday, so it can read who opened what and put the follow-up on the board.",
    ],
    byHand: ["Asking whether the document arrived", "Typing the follow-up into the board"],
    names: ["Sales Pipeline"],
    link: { label: SECTIONS.pagetrail.link, href: SECTIONS.pagetrail.url },
    picture: {
      sample: "Sample document",
      captions: ["Pages read, in Pagetrail", "In the team's chat", "The follow-up Claude put on the board"],
      doc: {
        title: "White paper",
        pages: [{ name: "Overview", read: 0.4 }, { name: "Training records", read: 0.9 }, { name: "Deployments", read: 0.6 }, { name: "Health", read: 1 }, { name: "Pricing", read: 0.2 }],
        alert: { from: "Pagetrail", text: "Visit ended: White paper" },
      },
      rows: [{ board: "Sales Pipeline", group: "New leads", item: "Sample Dog Training", cells: ["Dec 21"], byClaude: true }],
      cellHeads: ["Follow up"],
    },
  },
  {
    id: "engineering",
    title: "Engineering with Claude",
    workspace: "Engineering",
    problem: "Engineering's plan drifts from its work when progress has to be added up and updated by hand.",
    setup: [
      "Eng Board and Roadmap hold the work.",
      "Each item's timeline and progress roll up from its subitems, beside Priority, Area and Impact columns.",
      "Claude is connected over MCP and works in the same boards as people.",
    ],
    byHand: ["Adding up an item's progress from its subitems", "Copying work from a chat with Claude onto the board"],
    names: ["Eng Board", "Roadmap"],
    picture: {
      sample: "Sample rows",
      captions: ["Eng Board"],
      rows: [
        { board: "Eng Board", group: "This week", item: "Fix the link in the sign-up email", status: "In Progress", progress: [2, 3], cells: ["High"] },
        { board: "Eng Board", group: "This week", item: "Load the settings page sooner", status: "To Do", progress: [0, 4], cells: ["Medium"] },
        { board: "Eng Board", group: "This week", item: "Update the API docs", status: "Done", progress: [3, 3], cells: ["Low"] },
        { board: "Eng Board", group: "This week", item: "Write tests for the export", status: "To Do", progress: [0, 2], cells: ["Medium"], byClaude: true },
      ],
      cellHeads: ["Priority"],
    },
  },
];

const total = boardTotal(WORKSPACES);

export const CASE_STUDY = {
  path: CASE_STUDY_PATH,
  team: "DogBase",
  site: "https://www.dogbase.co",
  about: "DogBase makes software for working-dog teams to track training, deployments and health.",
  workspaces: WORKSPACES,
  stories: STORIES,
  /** The story shown first, and the one a page without JavaScript shows. */
  initial: "demo" as StoryId,
  disclosure: `DogBase is not an outside customer: ${maker} makes both.`,
  sample: "Sample rows",
  byClaude: BY_CLAUDE,
  setupTitle: "How DogBase set it up",
  byHandTitle: "No longer done by hand",
  section: {
    label: "Case study",
    title: "We run DogBase on Tuesday.",
    intro: `${owner} It makes software for working-dog teams, and the whole company runs in one Tuesday team.`,
    pick: "What DogBase runs on Tuesday",
    stories: "Stories",
    link: "Read the DogBase case study",
    /** Under the window: the one line that keeps the scale. */
    scale: `${WORKSPACES.length} workspaces and ${total} boards. The values shown are samples: DogBase's own stay private.`,
  },
  page: {
    metaTitle: "We run DogBase on Tuesday: a case study",
    description: "How DogBase, another company by Tuesday's maker, runs on Tuesday: demo requests that become deals, replies that sort themselves, forms and Claude.",
    title: "We run DogBase on Tuesday",
    answer: `${owner} Its demo requests, sales replies, marketing forms, shared documents and engineering all run in one Tuesday team.`,
    breadcrumb: "DogBase case study",
    siteLink: "dogbase.co",
    problemTitle: "The problem",
    stories: STORIES.map((s) => ({ id: s.id })),
    addsUp: {
      title: "What it adds up to",
      points: [
        "One place to look: sales, marketing and engineering are boards in one team.",
        "Nothing is retyped between a form, an inbox and a board.",
        "Rules do the moving: they set statuses, send the emails and pass items to the next board.",
        "Claude works in the same boards as people.",
      ],
    },
    cta: {
      title: "Run your own company on it",
      body: "Start with your team and the boards you need. Import the rest from Excel or CSV, or have Claude copy them from monday.com.",
    },
  },
  footerLink: "DogBase case study",
} as const;

type FooterGroup = { title: string; links: readonly { label: string; href: string }[] };

/** The footer's groups with the case study first under More. */
export function withCaseStudy(groups: readonly FooterGroup[]): FooterGroup[] {
  return groups.map((g) => (g.title === "More" ? { ...g, links: [{ label: CASE_STUDY.footerLink, href: CASE_STUDY.path }, ...g.links] } : g));
}
