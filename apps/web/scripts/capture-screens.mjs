/**
 * Captures the landing page screenshots from the seeded demo team: pnpm --filter @tuesday/web demo:capture
 * Run demo:seed first. Pass --build to rebuild the app (it builds on its own when .next has no build). Pass
 * --only=reply-thread (names comma-separated) to write only those screens and their focus rectangles; the rest of
 * public/site/ and shot-focus.json stay as they are.
 *
 * Starts `next start` on port 3200 against DEMO_DATABASE_URL with TUESDAY_E2E=1 (the test-only magic-link capture),
 * signs in as maya@demo.test, and writes PNG and WebP at 2× into public/site/. Fails if a file is over 400 KB.
 *
 * "What's in the box" shows each feature's screen in a 5:4 stage, so its shots are taken at 1280×1024. The board shot
 * (the social card) stays 1440×900 and the phone 390×844. Where a stage zooms toward part of a screen, the rectangle
 * is measured here and written to src/components/site/shot-focus.json (fractions of the image).
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import pg from "pg";
import sharp from "sharp";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const OUT = fileURLToPath(new URL("../public/site/", import.meta.url));
const FOCUS_FILE = fileURLToPath(new URL("../src/components/site/shot-focus.json", import.meta.url));
const PORT = 3200;
const BASE = `http://localhost:${PORT}`;
const EMAIL = "maya@demo.test";
const SLUG = "lumen-demo-studio";
const MAX_BYTES = 400 * 1024;
const DOC_TITLE = "Field Notes 2.0 launch plan";
/** The address the app shows in its MCP guides: the cloud's, not this capture server's. */
const SHOWN_ORIGIN = "https://tuesdaywork.com";

try {
  process.loadEnvFile(fileURLToPath(new URL("../../../.env", import.meta.url)));
} catch {
  // No root .env: the environment carries the settings.
}

const url = process.env.DEMO_DATABASE_URL ?? "postgres://localhost:5432/tuesday_demo";
const dbName = decodeURIComponent(new URL(url).pathname.slice(1));
if (!/(^|[_-])demo($|[_-])/.test(dbName)) {
  console.error(`Refusing to capture from "${dbName}": the demo database's name must contain "demo".`);
  process.exit(1);
}

const env = {
  ...process.env,
  DATABASE_URL: url,
  BETTER_AUTH_URL: BASE,
  BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? "demo-only-secret-0123456789abcdef0123",
  TUESDAY_E2E: "1",
  // Settings → Preferences shows the email switches only when a mailer is set. Nothing is sent: E2E captures sign-in
  // links, and nothing listens on this port, so the worker's notification emails fail on this machine.
  SMTP_URL: process.env.SMTP_URL ?? "smtp://localhost:2525",
  NEXT_TELEMETRY_DISABLED: "1",
};
// Uploads and AI are not part of the screenshots.
delete env.TUESDAY_SECRET_KEY;

/** The demo team's board ids and form token, read by name (the seed makes new ids on every run). */
async function lookUp() {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const board = async (name) => {
      const { rows } = await client.query(
        "select b.id from boards b join organization o on o.id = b.account_id where o.slug = $1 and b.name = $2 and b.deleted_at is null",
        [SLUG, name],
      );
      if (!rows[0]) throw new Error(`No "${name}" board in the demo team. Run demo:seed first.`);
      return rows[0].id;
    };
    const launch = await board("Launch");
    const content = await board("Content calendar");
    const sales = await board("Sales pipeline");
    const juniper = await client.query("select id from items where board_id = $1 and name = $2 and parent_id is null and deleted_at is null", [sales, "Juniper Bakehouse"]);
    if (!juniper.rows[0]) throw new Error('No "Juniper Bakehouse" item on Sales pipeline. Run demo:seed first.');
    const item = async (name) => {
      const { rows } = await client.query("select id from items where board_id = $1 and name = $2 and deleted_at is null", [launch, name]);
      if (!rows[0]) throw new Error(`No "${name}" item on Launch. Run demo:seed first.`);
      return rows[0].id;
    };
    const items = {
      sync: await item("Fix notebook sync conflicts"),
      pricing: await item("Finalize pricing page copy"),
      pressKit: await item("Press kit: screenshots and logo pack"),
    };
    const { rows } = await client.query("select id, token from forms where board_id = $1 and title = $2", [launch, "Beta feedback"]);
    if (!rows[0]) throw new Error("No Beta feedback form. Run demo:seed first.");
    const doc = await client.query(
      "select d.id from docs d join organization o on o.id = d.account_id where o.slug = $1 and d.title = $2 and d.deleted_at is null",
      [SLUG, DOC_TITLE],
    );
    if (!doc.rows[0]) throw new Error(`No "${DOC_TITLE}" doc. Run demo:seed first.`);
    const ws = await client.query(
      "select w.id from workspaces w join organization o on o.id = w.account_id where o.slug = $1 and w.name = $2",
      [SLUG, "Studio"],
    );
    if (!ws.rows[0]) throw new Error('No "Studio" workspace. Run demo:seed first.');
    return { launch, content, sales, juniper: juniper.rows[0].id, items, formId: rows[0].id, formToken: rows[0].token, doc: doc.rows[0].id, workspace: ws.rows[0].id };
  } finally {
    await client.end();
  }
}

function build() {
  console.log("Building the app (this takes a few minutes)…");
  const r = spawnSync("pnpm", ["build"], { cwd: WEB, env, stdio: "inherit" });
  if (r.status !== 0) throw new Error("next build failed");
}

async function waitForServer(server) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error(`next start exited with ${server.exitCode}`);
    try {
      const res = await fetch(`${BASE}/api/auth/ok`);
      if (res.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`The app didn't answer on ${BASE} within 90 s`);
}

async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch (err) {
    // Playwright's own Chromium isn't installed for this version: use the installed Google Chrome instead.
    console.warn(`Bundled Chromium unavailable (${String(err).split("\n")[0]}); using Google Chrome.`);
    return chromium.launch({ channel: "chrome" });
  }
}

/** No toasts, no text caret, no scrollbars: only the product. */
const CLEAN_CSS = `
  [data-sonner-toaster], section[aria-label^="Notifications"] { display: none !important; }
  * { caret-color: transparent !important; }
  ::-webkit-scrollbar { display: none; }
  * { scrollbar-width: none; }
`;

async function newPage(browser, viewport) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 2, colorScheme: "light", reducedMotion: "reduce", locale: "en-US",
    ...(viewport.width < 768 ? { isMobile: true, hasTouch: true } : {}),
  });
  await context.addInitScript((css) => {
    const add = () => {
      const style = document.createElement("style");
      style.textContent = css;
      document.head.appendChild(style);
    };
    if (document.head) add();
    else document.addEventListener("DOMContentLoaded", add);
  }, CLEAN_CSS);
  return { context, page: await context.newPage() };
}

async function signIn(page) {
  await page.goto(`${BASE}/sign-in`);
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.getByText("Check your email").waitFor();
  const res = await page.request.get(`${BASE}/api/test/magic-link?email=${encodeURIComponent(EMAIL)}`);
  const { url: link } = await res.json();
  if (!link) throw new Error(`No magic link captured for ${EMAIL}`);
  await page.goto(link);
  // The link lands on /onboarding, which re-activates the team and goes on to My Work.
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in") && !u.pathname.startsWith("/onboarding"), { timeout: 30_000 });
  // Maya is also in Side Project, and onboarding opens whichever team comes first: make Lumen Studio the active team,
  // so the boards below open and My Work shows Side Project's items as the other team.
  const status = await page.evaluate(async (organizationSlug) => {
    const res = await fetch("/api/auth/organization/set-active", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ organizationSlug }) });
    return res.status;
  }, SLUG);
  if (status !== 200) throw new Error(`Couldn't make ${SLUG} the active team (${status})`);
}

async function settle(page, { keepFocus = false } = {}) {
  await page.evaluate(() => document.fonts.ready);
  // No focus ring on whatever took focus on open (the Automations center focuses its Close button). An open popover
  // keeps its focus: it closes when focus leaves it.
  if (!keepFocus) await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : undefined));
  await page.mouse.move(0, 0);
  // Let lazy cells and layout settle; motion is reduced, so nothing is mid-animation.
  await page.waitForTimeout(800);
}

/** The table marks board-rows-rendered once its first rows are on screen. */
async function openBoard(page, path) {
  await page.goto(`${BASE}${path}`);
  await page.waitForFunction(() => performance.getEntriesByName("board-rows-rendered").length > 0, null, { timeout: 30_000 });
  await settle(page);
}

/** The kanban has no render mark: wait for its first card. */
async function openKanban(page, path, firstCard) {
  await page.goto(`${BASE}${path}`);
  await page.getByLabel(firstCard, { exact: true }).first().waitFor();
  await settle(page);
}

/**
 * The part of the screen a stage zooms toward: the union of the locators' boxes, padded, in fractions of the viewport
 * (so of the image), rounded to 3 places and kept inside the image.
 */
async function measure(page, locators, pad = 16) {
  const { width, height } = page.viewportSize();
  const boxes = [];
  for (const l of locators) {
    const box = await l.boundingBox();
    if (!box) throw new Error(`No box for ${l}`);
    boxes.push(box);
  }
  const x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad);
  const y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad);
  const x1 = Math.min(width, Math.max(...boxes.map((b) => b.x + b.width)) + pad);
  const y1 = Math.min(height, Math.max(...boxes.map((b) => b.y + b.height)) + pad);
  const r = (n) => Math.round(n * 1000) / 1000;
  return { x: r(x0 / width), y: r(y0 / height), w: r((x1 - x0) / width), h: r((y1 - y0) / height) };
}

/** Every image on the page has loaded (file thumbnails come from the upload route). */
async function imagesLoaded(page) {
  await page.waitForFunction(() => [...document.images].every((img) => img.complete && img.naturalWidth > 0), null, { timeout: 15_000 });
}

/** The screens --only=a,b asks for, or null for all of them. */
const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length).split(",").filter(Boolean) ?? null;

/** Every screen reached, written or not, so a misspelled --only fails. */
const saved = new Set();

/** PNG (palette-quantized) and WebP from one screenshot, each under 400 KB. */
async function save(name, shot) {
  saved.add(name);
  if (only && !only.includes(name)) return;
  const results = [];
  let webp;
  for (const quality of [82, 76, 70, 64]) {
    webp = await sharp(shot).webp({ quality, effort: 6 }).toBuffer();
    if (webp.length <= MAX_BYTES) break;
  }
  let png;
  for (const colors of [256, 192, 128, 96]) {
    png = await sharp(shot).png({ palette: true, colors, compressionLevel: 9, effort: 10 }).toBuffer();
    if (png.length <= MAX_BYTES) break;
  }
  for (const [ext, buf] of [["webp", webp], ["png", png]]) {
    if (buf.length > MAX_BYTES) throw new Error(`${name}.${ext} is ${Math.round(buf.length / 1024)} KB, over 400 KB`);
    await writeFile(`${OUT}${name}.${ext}`, buf);
    results.push(`${name}.${ext} ${Math.round(buf.length / 1024)} KB`);
  }
  const { width, height } = await sharp(shot).metadata();
  console.log(`${results.join(", ")} (${width}×${height})`);
}

async function capture() {
  const ids = await lookUp();
  await mkdir(OUT, { recursive: true });
  const focus = {};
  const browser = await launchBrowser();
  try {
    // The social card's board, 1440 wide (og-image.tsx reads board.png).
    const desktop = await newPage(browser, { width: 1440, height: 900 });
    await signIn(desktop.page);
    await openBoard(desktop.page, `/boards/${ids.launch}`);
    await save("board", await desktop.page.screenshot());

    // What's in the box: one 5:4 screen per feature, in the same session, so every sidebar matches.
    const box = await newPage(browser, { width: 1280, height: 1024 });
    await box.context.addCookies(await desktop.context.cookies());
    const page = box.page;
    const panel = () => page.getByRole("dialog");

    await openBoard(page, `/boards/${ids.launch}`);
    await save("table", await page.screenshot());

    await openKanban(page, `/boards/${ids.content}?view=kanban`, "Field Notes 2.0 is here");
    await save("kanban", await page.screenshot());

    // Two items open on their subitems.
    await openBoard(page, `/boards/${ids.launch}`);
    await page.getByRole("button", { name: "Show subitems of Fix notebook sync conflicts" }).click();
    await page.getByText("Patch the conflict resolver").first().waitFor();
    await page.getByRole("button", { name: "Show subitems of App Store listing and release notes" }).click();
    await page.getByText("Update the listing screenshots").first().waitFor();
    await settle(page);
    focus.subitems = { rows: await measure(page, [page.getByText("Fix notebook sync conflicts").first(), page.getByText("Patch the conflict resolver").first()], 24) };
    await save("subitems", await page.screenshot());

    // Formulas and rollups: the two computed columns beside the names, two items open on their subitems.
    await openBoard(page, `/boards/${ids.launch}`);
    for (const [item, sub] of [["Fix notebook sync conflicts", "Patch the conflict resolver"], ["Record the onboarding video", "Edit and caption"]]) {
      await page.getByRole("button", { name: `Show subitems of ${item}` }).click();
      await page.getByText(sub).first().waitFor();
    }
    // Scroll the table to its last columns; the name column stays put.
    await page.getByText("Days left", { exact: true }).first().evaluate((el) => el.scrollIntoView({ inline: "end", block: "nearest" }));
    await settle(page);
    focus.formulas = {
      columns: await measure(page, [page.getByText("Steps due", { exact: true }).first(), page.getByText("Days left", { exact: true }).first(), page.getByText("Edit and caption").first()], 24),
    };
    await save("formulas", await page.screenshot());

    // The item panel: values (with files), subitems and the start of the updates.
    await page.goto(`${BASE}/boards/${ids.launch}?item=${ids.items.sync}`);
    await panel().getByText("Patch the conflict resolver").waitFor();
    await panel().getByText("the schema change lands Thursday", { exact: false }).waitFor();
    await imagesLoaded(page);
    await settle(page);
    // The panel's top: its name, values and subitems.
    focus.item = { panel: await measure(page, [panel().getByRole("heading").first(), panel().getByText("Patch the conflict resolver")]) };
    await save("item", await page.screenshot());

    // The panel's Activity tab on an item an AI agent changed: each change with who, how and Undo.
    await page.goto(`${BASE}/boards/${ids.launch}?item=${ids.items.pricing}`);
    await panel().getByRole("tab", { name: "Activity" }).click();
    await panel().getByText("created this item").waitFor();
    await panel().getByRole("tab", { name: "Activity" }).scrollIntoViewIfNeeded();
    await panel().getByRole("tab", { name: "Activity" }).evaluate((el) => el.scrollIntoView({ block: "start" }));
    await settle(page);
    focus.activity = { log: await measure(page, [panel().getByRole("tab", { name: "Activity" }), panel().getByText("created this item")]) };
    await save("activity", await page.screenshot());

    // The press kit's Files tab: files from its Files cell and from an update, in one list.
    await page.goto(`${BASE}/boards/${ids.launch}?item=${ids.items.pressKit}`);
    await panel().getByRole("tab", { name: "Files" }).click();
    await panel().getByText("press-page-mock.png").first().waitFor();
    await imagesLoaded(page);
    await settle(page);
    focus.files = { tab: await measure(page, [panel().getByRole("tab", { name: "Files" }), panel().getByText("press-release-draft.md").first()], 24) };
    await save("files", await page.screenshot());

    // The press release open in the file viewer, over the board (?file= opens it from any page).
    await panel().getByText("press-release-draft.md").first().click();
    await page.getByRole("dialog", { name: "press-release-draft.md" }).getByText("Add a quote from a beta reader").waitFor();
    await settle(page);
    await save("file-viewer", await page.screenshot());

    await page.goto(`${BASE}/my-work`);
    await page.getByRole("heading", { name: "My Work" }).first().waitFor();
    await settle(page);
    await save("my-work", await page.screenshot());

    await page.goto(`${BASE}/inbox`);
    await page.getByRole("group", { name: "Inbox entries" }).waitFor();
    await settle(page);
    focus.inbox = { list: await measure(page, [page.getByRole("heading", { name: "Inbox", exact: true }), page.getByRole("group", { name: "Inbox entries" })]) };
    await save("inbox", await page.screenshot());

    // The same Inbox for the sales section, zoomed to this morning's replies summary and the two hot entries under it.
    const entries = page.getByRole("group", { name: "Inbox entries" });
    await entries.getByText(/^Sales pipeline: \d+ replies\./).first().waitFor();
    await entries.getByText(/New lead: Brightlane Dental replied\./).first().waitFor();
    await settle(page);
    focus["reply-summary"] = { list: await measure(page, [page.getByRole("heading", { name: "Inbox", exact: true }), entries.getByRole("listitem").nth(2)], 24) };
    await save("reply-summary", await page.screenshot());

    // Inbox → Replies, the Needs you view: each reply with how the AI read it.
    await page.goto(`${BASE}/inbox?tab=replies`);
    const replies = page.getByRole("group", { name: "Replies" });
    await replies.getByRole("listitem").filter({ hasText: "Dana Reyes" }).getByText("Hot", { exact: true }).waitFor();
    await replies.getByRole("listitem").filter({ hasText: "Greta Holm" }).waitFor();
    await settle(page);
    focus.replies = { list: await measure(page, [page.getByRole("tab", { name: "Needs you", exact: true }), replies]) };
    await save("replies", await page.screenshot());

    // A Sales pipeline item on its Emails tab: the campaign email, Dana's reply labelled Hot, and the reply box open under it.
    await page.goto(`${BASE}/boards/${ids.sales}?item=${ids.juniper}`);
    await panel().getByRole("tab", { name: /^Emails/ }).click();
    const thread = panel().getByRole("listitem").filter({ hasText: "pricing for our three locations" }).first();
    await thread.getByText("Hot", { exact: true }).waitFor();
    await thread.getByRole("button", { name: "Write reply" }).click();
    await thread.getByLabel("Write a reply").waitFor();
    // The whole thread on screen, from its subject down to the reply box.
    await thread.evaluate((el) => el.scrollIntoView({ block: "end" }));
    await settle(page);
    focus["reply-thread"] = { thread: await measure(page, [thread]) };
    await save("reply-thread", await page.screenshot());

    // Settings → Preferences: the email switches (a fieldset, so a group named by its legend).
    await page.goto(`${BASE}/settings/preferences`);
    const prefs = page.getByRole("group", { name: "Email me when" });
    await prefs.waitFor();
    await settle(page);
    focus["email-notifications"] = { prefs: await measure(page, [prefs], 24) };
    await save("email-notifications", await page.screenshot());

    // The Studio workspace's page: summary, Needs attention, boards and folders, recent activity.
    await page.goto(`${BASE}/workspaces/${ids.workspace}`);
    await page.getByRole("list", { name: "Needs attention" }).waitFor();
    await settle(page);
    await save("workspace", await page.screenshot());

    await page.goto(`${BASE}/boards/${ids.launch}?automations=rules`);
    const center = page.getByRole("dialog", { name: "Automations" });
    await center.getByRole("list", { name: "Rules" }).waitFor();
    await settle(page);
    focus.automations = { rules: await measure(page, [center.getByRole("heading", { name: "Rules on this board" }), center.getByRole("list", { name: "Rules" })]) };
    await save("automations", await page.screenshot());

    // The rule builder: a rule read as a sentence, each part a choice.
    await center.getByRole("button", { name: /Finished work moves to Done/ }).click();
    await center.getByRole("group", { name: "Rule" }).waitFor();
    await settle(page);
    focus["rule-builder"] = { rule: await measure(page, [center.getByRole("group", { name: "Rule" }), center.getByRole("status", { name: "Sentence" })], 24) };
    await save("rule-builder", await page.screenshot());

    // The new-lead rule on Sales pipeline: an email from someone new, and only if AI reads it as engaged.
    await page.goto(`${BASE}/boards/${ids.sales}?automations=rules`);
    await center.getByRole("list", { name: "Rules" }).waitFor();
    await center.getByRole("button", { name: /New lead from a cold email reply/ }).click();
    await center.getByRole("group", { name: "Rule" }).waitFor();
    await settle(page);
    focus["lead-rule"] = { rule: await measure(page, [center.getByRole("group", { name: "Rule" }), center.getByRole("status", { name: "Sentence" })], 24) };
    await save("lead-rule", await page.screenshot());

    await page.goto(`${BASE}/boards/${ids.launch}?automations=history`);
    await center.getByRole("list", { name: "Runs" }).waitFor();
    await settle(page);
    focus["run-history"] = { runs: await measure(page, [center.getByRole("heading", { name: "Run history" }), center.getByRole("list", { name: "Runs" })]) };
    await save("run-history", await page.screenshot());

    await page.goto(`${BASE}/boards/${ids.launch}?view=form&form=${ids.formId}`);
    await page.getByRole("tab", { name: "Edit" }).waitFor();
    await page.getByText("What happened?").first().waitFor();
    await settle(page);
    await save("form-builder", await page.screenshot());

    await page.goto(`${BASE}/f/${ids.formToken}`);
    await page.getByRole("heading", { name: "Beta feedback" }).waitFor();
    // A respondent part-way through: two answers typed and a choice picked.
    await page.getByLabel("What happened?").fill("Search misses notes I wrote offline");
    await page.getByLabel("Tell us more").fill("I wrote three notes on the train. Back online, search found two of them until I restarted the app.");
    await page.getByText("High", { exact: true }).click();
    await settle(page);
    await save("form", await page.screenshot());

    // The launch plan in its folder, in the live editor (its item links show their statuses).
    await page.goto(`${BASE}/docs/${ids.doc}`);
    await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Launch" }).waitFor();
    await page.getByText("What we measure").first().waitFor();
    await settle(page);
    await save("docs", await page.screenshot());

    // Settings → Connected apps, with Claude's guide open. The MCP address reads as the cloud's, not localhost:3200, and
    // the note only a local address gets (Claude needs a public HTTPS one) is hidden.
    await page.goto(`${BASE}/settings/connect?app=claude`);
    const steps = page.getByRole("region", { name: "Setup steps" });
    await steps.waitFor();
    await steps.getByRole("note").filter({ hasText: "needs a public HTTPS address" }).evaluate((el) => { el.style.display = "none"; });
    await page.evaluate(([from, to]) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.nodeValue?.includes(from)) n.nodeValue = n.nodeValue.replaceAll(from, to);
      for (const input of document.querySelectorAll("input, textarea")) if (input.value.includes(from)) input.value = input.value.replaceAll(from, to);
    }, [BASE, SHOWN_ORIGIN]);
    await settle(page);
    focus.connect = { guide: await measure(page, [page.getByText("Tuesday MCP URL"), steps]) };
    await save("connect", await page.screenshot());

    // Import is a settings page (owners and admins): the file upload and the MCP route side by side.
    await page.goto(`${BASE}/settings/import`);
    await page.getByRole("heading", { name: "Import a board" }).waitFor();
    await settle(page);
    await save("import", await page.screenshot());

    // Settings → Email: Maya's mailbox open on its boards (Sales pipeline and Launch) and where new people go.
    await page.goto(`${BASE}/settings/email`);
    const mailboxes = page.getByRole("list", { name: "Connected mailboxes" });
    await mailboxes.getByText("maya@lumenstudio.test").waitFor();
    await mailboxes.getByText(/^Checked /).waitFor();
    await mailboxes.getByRole("button", { name: "Edit mailbox" }).click();
    const editing = page.getByRole("dialog");
    await editing.getByRole("checkbox", { name: "Sales pipeline" }).waitFor();
    await editing.getByText("New people go to").waitFor();
    await settle(page);
    focus["mailbox-boards"] = { mailbox: await measure(page, [editing]) };
    await save("mailbox-boards", await page.screenshot());

    // The phone shares the desktop session's cookies.
    const phone = await newPage(browser, { width: 390, height: 844 });
    await phone.context.addCookies(await desktop.context.cookies());
    // On a phone the table shows names only; the kanban shows the status colours.
    await openKanban(phone.page, `/boards/${ids.launch}?view=kanban`, "Load test the export service");
    await save("phone-board", await phone.page.screenshot());
  } finally {
    await browser.close();
  }
  // With --only, the other screens keep the rectangles they were taken with.
  const unknown = only?.filter((name) => !saved.has(name)) ?? [];
  if (unknown.length) throw new Error(`No screen is named ${unknown.join(", ")}.`);
  const kept = only ? JSON.parse(await readFile(FOCUS_FILE, "utf8")) : {};
  for (const name of Object.keys(focus)) if (only && !only.includes(name)) delete focus[name];
  await writeFile(FOCUS_FILE, `${JSON.stringify({ ...kept, ...focus }, null, 2)}\n`);
}

const rebuild = process.argv.includes("--build");
if (rebuild || !existsSync(`${WEB}.next/BUILD_ID`)) build();

const server = spawn(`${WEB}node_modules/.bin/next`, ["start", "--port", String(PORT)], { cwd: WEB, env, stdio: ["ignore", "inherit", "inherit"], detached: true });
try {
  await waitForServer(server);
  await capture();
} catch (err) {
  console.error(err instanceof Error ? err.stack ?? err.message : err);
  process.exitCode = 1;
} finally {
  // Stop next and anything it started (its own process group).
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {
    server.kill("SIGTERM");
  }
}
