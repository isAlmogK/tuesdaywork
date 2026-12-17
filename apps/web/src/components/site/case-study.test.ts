import { expect, test } from "vitest";
import { isSitePath } from "@/lib/site-paths";
import { ALLOWED_NAMES, CASE_STUDY, CASE_STATUSES, STATUS_COLORS, withCaseStudy } from "./case-study";
import { boardTotal } from "./case-study-logic";
import { BANNED_WORDS, META, SECTIONS } from "./content";
import { llmsAbout } from "./llms-about";
import { PAGES } from "./pages";

/** Every string in a value, however deep. */
const strings = (v: unknown): string[] =>
  typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];

const story = (id: string) => CASE_STUDY.stories.find((s) => s.id === id)!;

test("five stories, in the owner's order, the demo request first", () => {
  expect(CASE_STUDY.stories.map((s) => [s.id, s.title])).toEqual([
    ["demo", "A demo request becomes a deal"],
    ["replies", "Replies sort themselves"],
    ["marketing", "Marketing runs on forms"],
    ["pagetrail", "Know when a document was read"],
    ["engineering", "Engineering with Claude"],
  ]);
  expect(CASE_STUDY.initial).toBe("demo");
  expect(CASE_STUDY.page.stories.map((s) => s.id)).toEqual(CASE_STUDY.stories.map((s) => s.id));
});

test("each story has a problem in one sentence, how it was set up, and what is no longer done by hand", () => {
  for (const s of CASE_STUDY.stories) {
    expect(s.problem.split(/(?<=\.)\s/), s.id).toHaveLength(1);
    expect(s.setup.length, s.id).toBeGreaterThanOrEqual(2);
    expect(s.byHand.length, s.id).toBeGreaterThanOrEqual(1);
  }
});

test("one quiet line keeps the scale: 5 workspaces and 29 boards", () => {
  expect(CASE_STUDY.workspaces).toHaveLength(5);
  expect(boardTotal(CASE_STUDY.workspaces)).toBe(29);
  expect(CASE_STUDY.section.scale).toContain("5 workspaces and 29 boards");
  expect(strings(CASE_STUDY).filter((s) => s.includes("29 boards"))).toHaveLength(1);
});

test("only the cleared board and form names are used, and every one a story names is among them", () => {
  expect(ALLOWED_NAMES).toEqual([
    "Sales Pipeline", "Demo Request", "Custom Type Intake Form", "Customer Testimonial", "Community Events", "K9 Links",
    "Blog Content Planning", "Conferences", "Eng Board", "Roadmap",
  ]);
  for (const s of CASE_STUDY.stories) for (const n of s.names) expect(ALLOWED_NAMES, s.id).toContain(n);
  expect(story("marketing").names).toEqual(expect.arrayContaining(["Customer Testimonial", "Community Events", "K9 Links", "Custom Type Intake Form", "Blog Content Planning", "Conferences"]));
});

test("the facts behind each story", () => {
  const text = (id: string) => strings(story(id)).join(" ");
  for (const s of ["dogbase.co", "number of K9s", "calendar", "Waiting", "Done", "Sales Pipeline"]) expect(text("demo"), s).toContain(s);
  for (const s of ["3 mailboxes", "label and a reason", "one last follow-up", "08:00"]) expect(text("replies"), s).toContain(s);
  for (const s of ["headshot", "Approved", "Shared", "calendar view", "after-action report", "Incoming", "And one for custom work"]) expect(text("marketing"), s).toContain(s);
  for (const s of ["also made by Almog Koren", "which pages", "team's chat", "Claude is connected to Pagetrail and Tuesday"]) expect(text("pagetrail"), s).toContain(s);
  for (const s of ["subitems", "Priority, Area and Impact", "MCP"]) expect(text("engineering"), s).toContain(s);
  // The custom-work form is Sales', never called a marketing form.
  expect(text("marketing")).not.toMatch(/marketing form/i);
});

test("Pagetrail is exactly one story, linked to its own site, and never said to make items by itself", () => {
  const withPagetrail = CASE_STUDY.stories.filter((s) => /pagetrail/i.test(strings(s).join(" ")));
  expect(withPagetrail.map((s) => s.id)).toEqual(["pagetrail"]);
  expect(story("pagetrail").link).toEqual({ label: SECTIONS.pagetrail.link, href: SECTIONS.pagetrail.url });
  expect(strings(story("pagetrail")).join(" ")).not.toMatch(/visit (creates|adds|makes)|automatically (creates|adds)/i);
});

test("it says plainly that the maker of Tuesday owns DogBase, and what DogBase makes", () => {
  expect(CASE_STUDY.section.intro).toContain("another company by Almog Koren, who makes Tuesday");
  expect(CASE_STUDY.page.answer).toContain("another company by Almog Koren, who makes Tuesday");
  expect(CASE_STUDY.disclosure).toContain("Almog Koren makes both");
  expect(CASE_STUDY.about).toBe("DogBase makes software for working-dog teams to track training, deployments and health.");
  expect(CASE_STUDY.site).toBe("https://www.dogbase.co");
});

test("every picture's rows are visibly samples, in the app's statuses or the board's own label", () => {
  expect(CASE_STUDY.sample).toBe("Sample rows");
  expect(CASE_STATUSES).toEqual(["To Do", "In Progress", "Stuck", "Backlog", "Done", "Waiting", "Incoming", "In Discussion"]);
  expect(STATUS_COLORS).toMatchObject({ "To Do": "blue", "In Progress": "orange", Stuck: "red", Backlog: "gray", Done: "green" });
  // The boards' own labels, in the colours they have there.
  expect(STATUS_COLORS).toMatchObject({ Waiting: "blue", Incoming: "blue", "In Discussion": "red" });
  for (const s of CASE_STUDY.stories) {
    for (const r of s.picture.rows) if (r.status) expect(CASE_STATUSES, `${s.id}: ${r.item}`).toContain(r.status);
    expect(s.picture.sample, s.id).toMatch(/^Sample/);
  }
  expect(story("engineering").picture.rows.filter((r) => r.byClaude)).toHaveLength(1);
  expect(story("pagetrail").picture.rows.filter((r) => r.byClaude)).toHaveLength(1);
});

test("the pictures do what the boards do", () => {
  const [request, deal] = story("demo").picture.rows;
  // The form's Name question names the item, and the same item moves on.
  expect(request!.item).toBe(story("demo").picture.form!.fields[0]!.value);
  expect(deal!.item).toBe(request!.item);
  // The rule that adds a lead sets In Discussion; Sales Pipeline has no To Do.
  expect(story("replies").picture.rows[0]!.status).toBe("In Discussion");
  for (const s of CASE_STUDY.stories) for (const r of s.picture.rows) if (r.board === "Sales Pipeline") expect([undefined, "In Discussion"], s.id).toContain(r.status);
  // A month cell is narrow: an event's name has to fit in it.
  for (const e of story("marketing").picture.calendar!.events) expect(e.name.length, e.name).toBeLessThanOrEqual(9);
});

test("the page sums it up in three or four plain points", () => {
  expect(CASE_STUDY.page.addsUp.points.length).toBeGreaterThanOrEqual(3);
  expect(CASE_STUDY.page.addsUp.points.length).toBeLessThanOrEqual(4);
});

test("the copy is plain: no em dash, banned words, addresses, other tools, results or private boards", () => {
  const all = strings(CASE_STUDY);
  expect(all.length).toBeGreaterThan(60);
  for (const s of all) {
    expect(s).not.toContain("—");
    expect(s).not.toMatch(/seamless|unlock|supercharge|revolutioni[sz]e|all-in-one/i);
    for (const w of BANNED_WORDS) expect(s.toLowerCase(), w).not.toContain(w.toLowerCase());
    expect(s).not.toMatch(/@|\bTODO\b|forecast|campaign/i);
    expect(s).not.toMatch(/investor|mentor|advisor|subscription|early access|data room/i);
    expect(s).not.toMatch(/slack|gmail|google|outlook|zapier|n8n|calendly|cal\.com|instantly/i);
    expect(s).not.toMatch(/\d+ ?%|\bsaved?\b|\d+ hours?|hours a|revenue|reply rate|faster than|more leads|\d+ customers/i);
    expect(s).not.toContain("Working on it");
  }
});

test("the page has its own title and description that fit a search result", () => {
  const { metaTitle, description } = CASE_STUDY.page;
  expect(metaTitle.length).toBeLessThanOrEqual(60);
  expect(description.length).toBeLessThanOrEqual(155);
  expect(CASE_STUDY.page.answer.split(/(?<=\.)\s/)).toHaveLength(2);
});

test("the page is public, in the sitemap's registry and listed in llms.txt", () => {
  const { path } = CASE_STUDY;
  expect(path).toBe("/customers/dogbase");
  expect(PAGES.map((p) => p.path)).toContain(path);
  expect(isSitePath(path)).toBe(true);
  expect(llmsAbout(true).split("\n")).toContain(`- [${CASE_STUDY.page.metaTitle}](${META.origin}${path}): ${CASE_STUDY.page.description}`);
});

test("the footer's More group links to the page first, and nothing else changes", () => {
  const groups = withCaseStudy(SECTIONS.footer.groups);
  expect(groups.map((g) => g.title)).toEqual(SECTIONS.footer.groups.map((g) => g.title));
  const more = groups.find((g) => g.title === "More")!;
  expect(more.links[0]).toEqual({ label: CASE_STUDY.footerLink, href: CASE_STUDY.path });
  expect(more.links.slice(1)).toEqual(SECTIONS.footer.groups.find((g) => g.title === "More")!.links);
});
