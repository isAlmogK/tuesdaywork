# Tuesday design

How Tuesday looks, and how to keep it that way. The tokens live in `apps/web/src/app/globals.css`; this page says what
each is for.

**The idea:** monday's grammar with Tuesday's own values. Colour-filled status cells, coloured group bars, one blue
primary button and dense rows, so monday users feel at home. Everything else is calm: neutral surfaces, hairline
borders, no decoration.

## Tokens

| Token | Light | For |
| --- | --- | --- |
| `--background` | white | The page |
| `--sidebar`, `--header-bg` | one step darker | The sidebar, the board header, column headers |
| `--sidebar-active` | a neutral grey fill | The active sidebar row (its text is full ink) |
| `--foreground` | ink, `oklch(0.31 0.014 265)` | Text |
| `--muted-foreground` | `oklch(0.52 0.018 265)` | Secondary text: counts, board names, column titles |
| `--sidebar-foreground` | dimmer ink | Sidebar rows; the active row is full ink |
| `--border`, `--grid-line` | hairlines | Borders and table grid lines |
| `--row-hover`, `--row-selected` | a light tint, a primary tint | Row hover; the row with the active cell, and the rows you have selected |
| `--primary` | `oklch(0.555 0.17 259)`, about `#2d6fd4` | The one main button per screen, links, the active view tab |
| `--ring`, `--cell-focus` | the primary | Focus rings and the active cell |
| `--label-<c>`, `--label-<c>-fg` | soft tint and its text | Tags, dropdowns, priority cells, avatars, kanban chips, the label picker |
| `--label-<c>-solid`, `--label-<c>-on` | solid fill and its text | Status cells, kanban lane headers, group and summary bars, swatches |
| `--shadow-edge` | a faint ink | The sticky first column's edge while the table scrolls sideways |

- Sixteen label colours, in this order: blue, green, orange, red, purple, pink, teal, yellow, indigo, lime, amber,
  cyan, sky, violet, rose, gray. Green, orange and red read as Done, In Progress and Stuck. Solid text is white, or
  dark on yellow, orange, lime, amber and cyan.
- Dark mode is a tinted navy ladder: raised layers (cards, popovers) are lighter, solids are a step deeper.
- In code, colours come from `apps/web/src/columns/shared/label-colors.ts`: `labelStyle` (soft), `solidLabelStyle`
  (solid), `solidColor` (bars and swatches), `accentColor` (coloured text such as group titles). Never write a raw
  colour in a component.
- Every text token passes 4.5:1 on its fill, light and dark. `apps/web/src/app/tokens.test.ts` checks it; add any new
  text/fill pair there.

## Where colour goes

- **Allowed, because it carries data:** status fills, soft priority tints, label pills, group bars and group titles,
  summary bars, the filled part of a Timeline cell in its group's colour (red when overdue), overdue dates in red, workspace, board and folder icons in their colour.
- **Goal progress:** a goal's bar, a target's bar, the dots on the Goals view's status chips and the board header's goal chip take the goal's status colour
  as a solid: achieved green, on track blue, behind orange, overdue red, dropped gray. With no status a card's bar is
  the page's ink (`foreground`, so a goal without a due date still reads as a figure, and never as "on track"); a
  target's bar, a Goal cell's bar and the header chip are `muted-foreground`.
- **Also data:** a person's avatar tint, one of blue, purple, teal, indigo, pink, sky, violet or cyan from their id
  (`personColor`); never green, orange, red or gray.
- **Allowed once per screen:** the primary button (New item on a board).
- **Also the primary:** focus rings, links, the selected row, the active view tab.
- **Group colours skip the status hues.** New groups take blue, purple, teal, indigo, pink or gray, never green,
  orange or red (`nextGroupColor` in `columns/shared/labels.ts`); existing groups keep theirs. The group menu offers just those six; a group can still hold another colour set through the API.
- **Nowhere else.** The sidebar, headers, toolbars, cards and sections stay neutral.

## Type

- Hanken Grotesk (`next/font/google`, `--font-hanken`) for everything; Geist Mono for IDs and code.
- `text-sm` 16px (line 24px) for body and cells, `text-xs` 14px (line 20px) for counts, labels and secondary text,
  `text-lg` 18px for the board name, settings sections and the item panel title, `text-xl` 24px for page titles.
  Hanken Grotesk's small x-height reads about a pixel smaller than Inter or Figtree, hence one step above the peers'
  13–14px. Write sizes as these tokens, never as `text-[15px]`.
  This scale is the app's: the site (`.site`) keeps `text-sm` 14px, `text-xs` 12px and `text-xl` 20px.
- Weights: 400 body, 500 cells, labels and buttons, 600 titles and group names.
- `tabular-nums` on counts, dates, numbers and IDs. Hanken's digits are tabular already; keep the class so a font
  change stays safe.

## Shape, depth and motion

- Radius 4px (`rounded-sm`, `rounded-md`) for cells, pills, inputs and buttons; 8px (`rounded-lg`, `rounded-xl`) for
  popovers, menus, dialogs and the item panel. Nothing above 8px except avatars, the Timeline cell's bar and the
  date picker's days (`rounded-full`).
- Shadows only on layers that float: popovers, menus, dialogs, the item panel, the sidebar sliding out while hidden,
  a kanban card being dragged, the chip that follows a dragged board row, the bulk bar, and the sticky first column's
  edge while the table scrolls sideways. Cards, sections and the sidebar have none.
- Motion: 100 to 150ms for hover and state changes, 200ms for the item panel. No fade-ins on page content.
  `prefers-reduced-motion` turns motion off (`globals.css`).
- A status or priority cell whose value changes wipes its new fill in from the left (200ms). Marking a My Work task
  done draws its check, sweeps the status, then the row fades (150ms after a 400ms hold). Loading frames have no
  shimmer.
- Shut down ends on a closing step in the same dialog: the title becomes the day's summary ("5 done today · 2 moved to
  tomorrow"), each done task gets a green check (Lucide, 16px, `solidColor("green")`) that fades and zooms in over
  150ms, 40ms after the one above, then "See you tomorrow." in muted text and one outline Close button. The checks
  animate under `motion-safe` only; with reduced motion they are simply there.

## Layout

- The frame (from 768px, like monday): the page background is the sidebar's colour, and every page sits on one panel
  beside the sidebar (8px gap top, right and bottom, 12px corners, 1px border, no shadow). Boards start 32px from the
  panel's left edge.
- The sidebar opens with the team menu: the team name with a chevron, a menu of your teams, Create another team and
  Settings. A quiet Hide sidebar button ends that row.
- The sidebar's foot has Search, Settings, Help, then the name, which opens the Account menu (name and email,
  Preferences, Sign out), with the theme toggle beside it. A "Skip to content" link is the first thing Tab reaches.
- Help (Lucide CircleHelp, a row like Settings; on the rail an icon with a tooltip) opens a menu: Contact support
  (LifeBuoy), Keyboard shortcuts (Keyboard; only where the page has its shortcuts button) and Connect an AI app (Plug).
  Contact support opens the support dialog: Topic (a Select, "Choose a topic"), Message, up to three screenshots (an
  outline "Add screenshots" button, then a row per file with its size and a Remove button), and the muted `text-xs`
  line "We'll also send your name, email, team, plan and the page you're on." Errors show inside it in the destructive
  ink and keep what was typed (closing keeps the draft too); after sending it says "Thanks. We'll reply to <email>,
  usually within one working day." with Done. With no support form the row links to the contact email (Tuesday Cloud)
  or "Report an issue" on GitHub (self-hosted, with ExternalLink), and the dialog, opened from the palette, says where
  to write. The palette has Contact support too, and the plan screen a ghost Contact support button in its header.
- **The plan line** (Tuesday Cloud only, `components/shell/plan-banner.tsx`): one slim row at the top of the page panel,
  above the page, `text-sm`, at least 36px tall, with a 1px line under it. It has no coloured fill, no icon and no
  warning colour: it is the page colour with text ("Your trial ends in 5 days.", "Your plan ended on 1 January. Renew by 15
  January to keep working.", "Your plan has ended. You can read everything, but not change it.") and, for admins, a
  "See plans" link in the primary colour with an underline on hover. It shows for the trial's last 7 days (everyone),
  during grace (admins only) and when read-only (everyone), and leaves the page's height alone when absent.
- **The plan screen** (`/plan`, outside the app frame) is a plain page on the background colour: a 56px header with the team
  menu, a ghost Back to My Work (only when the team works), a ghost Contact support and Sign out. Below it a single 48rem
  column. The title is `text-xl` semibold ("The trial for Acme has ended"), with muted `text-sm` lines under it (what works,
  the dates, "Your data is safe until 12 April 2027.", then "4 of 15 members · 1 of 2 mailboxes"). Then Plans: three 8px
  bordered cards in a row from 640px (stacked below), each the plan name, the price in `text-xl` with "a month", "Billed
  yearly, or $47 monthly", and the member limit; the team's own plan reads "Your plan" in muted `text-xs`. No highlight,
  no badges and no "popular". Admins then get Request an invoice (a form: plan, billing, company, address, country,
  optional VAT number and note; an error shows beside the button, never in a toast); members get one line asking an
  admin, and the admins' names. The last section, under a hairline, is Team and account: Delete team (owners) and Delete
  my account, both outline buttons that open a dialog whose destructive button stays off until the name or email is typed. Settings → Plan (admins) shows the same lines
  and form without the plans.
- **Limits in Settings.** At a plan's limit, Settings → Invites and Settings → Email show the count in muted text
  ("14 of 15 members", "1 of 2 mailboxes") and the form gives way to one sentence that names the plan that fits, with a
  See plans link.
- **The work email nudge** sits at the top of onboarding's "Name your team" card on Tuesday Cloud, for someone who signed
  in with a personal address and has no invitation waiting: a muted `text-sm` line ("You're signed in as <email>. A work
  address makes it easier for your team to find you."), an outline "Use a work email" button that signs out, and a hairline
  under it. It never blocks the form.
- The sidebar's Search row (Lucide Search, a muted ⌘K hint) opens the command palette. On a phone it also closes the
  sidebar sheet.
- The sidebar is 240px by default and resizes from 200 to 400px by its right edge (a 2px line on hover, the focus
  colour while dragging). Hidden, it leaves a 40px rail in its colour: Show, My Work, Inbox (an unread dot), a thin
  line, one icon per workspace in sidebar order (its own icon, active when the page is one of its boards), Help and
  Settings, each with a tooltip (32px, 44px on a touch screen). A workspace's icon opens a menu to its right: the
  workspace name, then its boards and folders in sidebar order, each with its icon. A folder is a sub-menu of its own
  boards and folders; docs, files and folders with no boards are left out, and an empty workspace shows a muted "No
  boards yet.". Hovering the rail's empty part slides the sidebar out as a floating layer (border and shadow, like a
  popover), but not while a workspace's menu is open.
- Sidebar nesting: a workspace's or folder's children start where its icon starts, so a child folder's chevron, or a
  board's, doc's or file's icon, sits under the parent's icon (24px a level; 28px under a workspace header). A thin
  guide line runs under the parent's chevron. Boards, docs and files line up with each other at each level.
- Workspaces are reordered by dragging their name (the same 2px focus-colour bar above or below the workspace) or
  with Move up / Move down in the workspace's menu (`<name> workspace menu`, disabled at the ends). The order is the
  team's, like boards and folders. Admins also see Delete workspace (red, Trash2) last in that menu after a separator,
  and at the end of the rail's workspace menu. A workspace's chevron opens and closes it; the sidebar remembers which
  are closed (per browser), new workspaces start open, a refresh keeps closed ones closed (the open page's too), and
  going to a page inside a closed workspace from within the app opens it.
- Deleting a workspace is permanent, so its dialog asks for the name: title `Delete “Marketing”?`, then "Its 4
  boards, 2 folders, 3 docs and 5 files go with it, with every item and update inside. This can't be undone." (zero
  counts left out), a field labelled "Type Marketing to confirm", and Cancel plus a destructive "Delete workspace" that
  stays disabled until the name matches (case counts; Enter confirms). Afterwards a plain toast `Deleted “Marketing”`
  (no Undo) and My Work when the open page was inside it.
- A workspace's name in the sidebar is a link to its page: a click opens the page and its tree, a double-click
  renames, dragging reorders. Its header row takes the active fill on that page. In the rail, the workspace menu's
  first row links to the page.
- Folder and workspace pages list boards, folders, docs and files. A board row ends with a 120 × 6px status bar (the
  Status column's solid fills in label order, items without a status in gray, hidden below 640px, a tooltip and
  accessible name like "Status: 4 Done, 3 without status"), "3 overdue" in the overdue red when there are any, the
  item count and "Updated 5m ago" (shown when the list is at least 36rem wide).
- The workspace page opens with a summary sentence, not tiles: a 160 × 6px bar (done in the green solid, stuck in the
  red solid, on the muted track), then "64% done · 128 items in 6 boards · 7 overdue · 12 due this week · 3 stuck"
  (zero counts left out; overdue and stuck in the overdue red). Below it, one full-width column: Needs attention
  (count after the heading; 8 rows, then "Show all N"; avatars, item over board name, the date in red or the status as
  a solid pill; each row opens the item), root boards, one group per folder (the folder's icon and path, "Campaigns /
  Q1", linking to it, over its board rows, then its docs, or "No boards or docs"), Docs and Files, and last Recent
  activity (15 entries: "Dana changed Status on Webinar #4" over "Webinars · 5m ago"). Stuck means a red, not-Done
  label on the Status column (the first one not titled "Priority"). For admins the header ends with a quiet ⋯ button (`Workspace menu`, like the
  board header's) holding Delete workspace.
- A board's menu, in the sidebar and in the board header, has Hide from my My Work (Lucide EyeOff), or Show in my My
  Work (Eye) when hidden. Hiding toasts "Hidden from your My Work" with Undo. Settings → Preferences lists the hidden
  boards ("Workspace / Board") under "Hidden from My Work", each with a ghost Show button, or "No boards hidden.".
  My Work's Boards tab (after Upcoming) lists your items per board: each section starts with the board's square and
  "Workspace /" in muted text, then the name and count, with an "Open board" link and a ⋯ menu (Hide from my My Work)
  on the right. The ⋯ menu also has Dates for My Work… (which Date and Timeline columns date items, in order); in a
  Date or Timeline column's settings the toggle is Counts for My Work. Hidden boards sit last under "Hidden from your My Work" (collapsed), each with an outline Show button.
- Item rows 40px, group headers 48px, the column header 40px (`ROW_HEIGHT` in `board/rows.ts`, `HEADER_HEIGHT` in
  `board/table/layout.ts`). The name column is 360px (`NAME_WIDTH`), in the Timeline view too.
- A board row's name cell reads, left to right: a 16px drag handle (Lucide GripVertical), a checkbox, the subitems
  toggle, the name, the update bubble and a ⋯ button (`<name> menu`). The handle, checkbox and ⋯ show on hover, focus
  and the active or selected row, and a checked row keeps its checkbox. Touch screens (`pointer-coarse`) show the checkbox and ⋯ and
  hide the handle. There is no rename pencil: Rename is in the menu, and Enter still renames. Subitems have only the ⋯. The
  handle is not a tab stop; it is named "Drag <name>".
- The row menu (⋯ and right-click, Radix `ContextMenu`): Open, Rename, Duplicate, Copy link, Move up, Move down, Move
  to group (a sub-menu of the groups, the current one ticked and disabled; hidden on a one-group board), Move to
  board… (top-level rows), then Delete (destructive) last. Move up and Move down show only when the board is grouped by its groups, and are disabled at the
  group's ends and while a sort is on. A subitem's menu is Open, Rename, Copy link and Delete. ⋯ always acts on its
  own row; right-click on a row that is one of several selected opens the bulk menu: "Move N items to" (the groups,
  a separator, then "Another board…"; on a one-group board a plain "Move N to board…"), "Duplicate N items",
  "Delete N items".
- Move to another board is a small dialog (`components/move-to-board-dialog.tsx`), the same on a board and in My
  Work: the title "Move “Name” to another board" or "Move 3 items to another board", one muted line on what carries
  over, the searchable Board picker New task uses, a Group select with the group's colour square (its first group
  chosen), then Cancel (outline) and Move (primary). The only other board is picked already. The rows leave at once,
  and the toast "Moved to Launch" has an Open action. There is no undo, so the dialog is the check.
- Selection: the checkbox toggles a row, Shift-click selects the range from the last one, `x` toggles the active row,
  Shift+↑ and Shift+↓ extend it, and Esc clears it (also from a row's or group's checkbox). Selected rows take
  `--row-selected`. A group header has a checkbox before its chevron: checked when all its rows are selected,
  indeterminate when some are, hidden when the group is empty. Subitems are never selected.
- The bulk bar floats 16px above the bottom of the board, centred (8px corners, 1px border, popover fill and shadow;
  slides up 200ms). It reads "3 selected" (also announced by a hidden live region), then Status, Owner, Date (each
  opens the column's own picker and applies to every selected row; a button is left out when the board has no such
  column or it is read-only), Move to (a menu of the groups when there are two or more, a separator, then Another
  board…), Duplicate, Delete (destructive text) and ✕
  (Clear selection). Below 640px the buttons show their icon only. It stays on one line at desktop width and wraps on
  a phone. The grid keeps 80px free under its last row while anything is selected. Delete always confirms; Move to
  confirms above 20 items; Duplicate takes up to 50 at a time, and any bulk action up to 500 (a message says so). Each
  bulk change is one undo entry, and the selection clears when it succeeds.
- Dragging a board row by its handle shows a 2px focus-colour bar on the edge where it will land; the dragged rows
  dim, and a chip with the grip and the name (or "3 items") follows the pointer. Dragging one of several selected rows
  moves them all. Holding the handle still for 200ms picks the row up. While a sort is on the handle is disabled, with
  the tooltip "Clear the sort to reorder". Grouped by a status or priority column the bar shows only under section
  headers, and a drop sets the column's value. Grouped by a dropdown, people or date column there is no handle.
- A board is: the header (name, quiet actions, underlined view tabs), the toolbar (New item first, then Search,
  Person, Filter, Sort, Hide and Group by as text buttons), then the table or kanban. Below 1280px the view controls
  show their icon only (and their count), with a tooltip and the same accessible name. Their dropdowns stop at 12rem
  and end the value in an ellipsis. The page never scrolls sideways: the table and the kanban scroll inside their own
  areas.
- A group: its title in the group colour with the count after it, centred column titles, rows with hairline grid
  lines, "+ Add item" last, then the summary row. A 4px bar in the group colour runs down the left edge of the rows,
  the add row and the summary row. The add row is a full table row (hairline under it, the placeholder where item
  names start, the active-cell ring while typing, no boxed input). An empty group ends with its add row: no summary.
- Kanban lanes end with the same "+ Add item" line under their cards (no box until hover or focus).
- **The Goals view** (the only view of a goals board's items: a goals board has no Table or Kanban tab and no Add
  view, and no tab row while Goals is its only tab). The header keeps New group; Automate shows only when the board
  already has rules. The toolbar is the primary "New goal" and Search: no Person, Filter, Sort, Hide or Group by. The
  page is one scrolling column with 16px padding:
  - Status chips (the My Work chip, 28px high): "All 3", then one per status that has goals (achieved, on track,
    behind, overdue, dropped) with an 8px dot in the status colour and the count in muted text, then "No due date",
    "No status" and "Not set up" with a hollow dot. A chip filters the cards; "All" clears it; the choice isn't saved.
    On a phone the chips are one line that scrolls sideways.
  - Goal cards in a grid: one column below 768px, two from 768px, three from 1280px, 12px gaps. With more than one
    group, each group's title sits above its cards in the group colour, followed by the group menu (a ghost icon
    button) and a ghost "New goal" that adds to that group; double-click the title to rename it. An empty group reads
    "No goals in this group yet." in muted text.
  - A card is bordered (8px radius, card fill, no shadow, 16px padding) and **always 232px high, whatever it knows**. What
    is missing is a small button in its own place, never another line. From the top: the name in `text-base` medium
    (at most two lines) with the status pill beside it; the number in `text-2xl` semibold with what it is out of in muted
    `text-sm` ("$18,000 of $100,000"; words such as "Done" are `text-base` medium), and a ghost pencil ("Edit goal"); a
    6px bar on a `muted` track with a 2px ink notch where the goal should be today; the pace in muted `text-xs` ("64%,
    should be 60% by now"); then one line for where the number comes from (a link to the board, with an arrow) or
    "Next: " and the first target not done.
  - Last, under a hairline: the owner (avatar and name, stacked avatars for several) or a ghost "+ Owner", and the due
    date in muted `text-xs` (red when overdue) or a ghost "+ Due date".
  - A click anywhere on a card opens the goal in the item panel. A goal measured by targets lists them there, in place
    of Subitems: the name, its number on the right, a 6px bar, where it comes from with its own pencil ("Edit target"),
    and "+ Add a target" last. A target with nothing saved reads "Set up this target".
  - A goal that is not set up is the same height with a dashed border: a gray "Not set up" pill, "Say how it's
    measured", "Finish setup" (outline) and an empty bar. When what a goal reads is gone, "Reconnect" sits there instead.
- **The goal chip** in a board's header, after the board's name, on a board that goals on other boards count: an
  outline chip (24px high, 4px radius) with a 16px ring in the goal's status colour, the goal's name and its percent in
  muted text ("Done" when achieved). It opens the goal. Below 640px the name is left out. Several goals: a target icon,
  "3 goals" and a chevron, which opens a list of the same rows with each goal's board under its name.
- **The goal dialog** makes a goal ("New goal") and edits one ("Edit goal", "Edit target"). It is 672px wide: from
  640px the form on the left and a 240px "Preview" of the card on the right (name, number, bar, source, owner and due
  date, live as you type); below 640px one column without the preview. The form: Name; "How is it measured?" as a
  radio list of bordered rows (Items done on a board, Items that match on a board, Total of a number column, One item
  is done, Its own targets, Its own steps, A number you update), the chosen row outlined in the primary colour and
  open with a one-line hint and its own fields; then Due date (an outline button that opens a calendar) and Owner side
  by side; "More" holds the status by hand. A counted or summed row has "Count" as two choices, "Everything so far"
  and "New from today", and a muted line under the target with the live number. A ghost "Only one group" under the
  board shows the group list. Buttons: Cancel and "Create goal" or "Save"; an existing goal also has a ghost
  "Disconnect".
- **A Goal cell's popover** in a table is the same form without the name, due date, owner and preview ("Connect" or
  "Save").
- A column header's menu: Rename, Settings, Hide column, then (Status columns only) Convert to Priority (Lucide Flag,
  behind a plain confirm: "Its labels and values stay…"), Move left / right, the sort items, and Delete column
  (destructive) last. Add column opens three groups with an icon and a hint on each type, and a search field.
- Menus are at least 14rem wide (and never wider than the screen) and their items never wrap. The row menus of boards,
  folders and workspaces start with Rename (a folder renames inline) and Change icon; boards and folders also have
  Copy link, and boards Duplicate. A workspace's ⋯ menu (New board, New doc, New folder) also has Import a board
  (Lucide FileUp, a link to Settings → Import) for admins only.
- Stacked avatars overlap with a ring in the page colour (the row's hover or selected colour inside a board row). Each
  avatar's initials sit on that person's tint.
- The item panel shows "Board · Group" in muted text under the title (on My Work and the Inbox the board is a link to
  it). Fields with a value show, plus the first Status, People and Date; the rest sit behind "Show N more fields" (and
  "Show fewer fields"), which the panel remembers per board. A field you are editing stays in view. Status and priority
  show as pills. Below 640px (`sm`) the panel is full width and each field is one column: the title (`text-xs`, muted)
  above its 44px value.
- The item panel's tabs are Updates · Emails · Files · Activity when the item shows email, otherwise Updates · Files ·
  Activity. Updates and Emails show a muted count after the name when above zero ("Emails 5", messages not threads).
  The Emails tab has New email at the top right, then the threads newest first: the newest open, each other one row
  (Lucide ChevronRight, the subject, a muted line with the sender, or "You", and the start of the newest message, its
  label chip or Sending… / Not sent, the time at the right; 44px on a touch screen). An email's own text shows 12
  lines, then Show full email when it is really cut off.
- To and Cc in the reply and new-email boxes are outlined chips ("Name · address", `text-xs`) with a Lucide X to remove,
  then a ghost Add button that opens a menu of addresses with checkmarks and stays open to choose several. An address is
  in one of the two. Cc is hidden when there is one address to choose from. Reply all is a ghost button, shown only when
  it would add someone. Chips, Add and menu rows are 44px on a touch screen.
- Expand panel (Lucide Maximize2, Minimize2 to collapse) sits before Copy for AI and is hidden below 640px. Expanded,
  the panel is up to 56rem wide and leaves at least a 3rem strip of the page; email text keeps a 75-character line and
  the reply and new-email boxes start at 10 lines. The choice is remembered in this browser for every item.
- Activity lists (the item panel, the workspace page) lead with the rule when an automation made the change:
  “Finished work moves to Done” moved this item, never the rule creator's name, or "An automation" once the rule is
  gone. In the item panel a muted Lucide Zap sits before the rule's name (there are no avatars to fill that slot).
  Every action has a plain sentence, and none prints an action id such as `boards.update`.
- Away from a board (My Work, the Inbox) an item opens in the same side panel and the page stays where it is.
- The Inbox is a list you can drive from the keys: J and K move, Enter opens the item in place, E marks read, # clears.
  The shortcuts button lists them. Each entry is one line of meta (board, team tag, time) under the sentence, with the
  actor's avatar. Clear all read asks first and says how many.
- The Inbox uses the full width of the page, like a board. Both its tabs put their views on one full-width tabs line,
  with the shortcuts button at its right end; narrow, the views scroll sideways, never the page. Notifications has All
  and Unread, then a row with the team filter, Mark all read and Clear all read. Replies has Needs you, All, Done, Not
  interested and Auto, then a row with the team, mailbox and board filters, each only when there is a choice. A replies
  summary opens its own view of Replies: one header line ("Replies summary: {board}" in `text-sm` medium, the period in
  muted `text-sm`, and an outline **Close summary** at the right) takes the place of the views line and the filters,
  and a row marked done shows a 14px check and "Done" in muted `text-xs` before its label. Empty: "No replies in this
  summary."
- Dragging a column header shows a 2px focus-colour bar on the edge where it will land; the dragged header dims.
- My Work shows one column header, which sticks under the tabs line; sections have no header of their own. Rows in a
  section run by date, then priority, then name. The team chip shows only on another team's rows. On a top-level
  item's row the board name is a button ("Move to another board" in its tooltip) that opens the Move to another board
  dialog; a subitem's stays text. The tab is in the
  address (`?tab=`).
- When My Work is narrow (below 896px of its own width) a task is one 44px line: the done circle, the name, then a 14px
  priority flag in the priority's accent colour, the date and a soft status pill (at most 112px); no priority, no flag. The
  board's name joins from 576px. Snooze is in the item panel's header, not on the row.
- My Work's header is one calm line: My Work, "N due today", then Plan my day or Shut down (ghost) and + New task (the
  one primary button). The tabs line holds the view controls on the right: the team filter (only in 2+ teams), View
  (My Work tab only: a ghost "View: Date" button, icon-only below 1280px, opening a menu with Group by and Show
  calendar events) and the keyboard button. Below 768px the header stacks: My Work and "N due today" on one line, then a
  full-width row with Plan my day (or Shut down) and + New task (each `flex-1`); the tabs line becomes a column, the tabs
  full width and the view controls right-aligned under them. The keyboard button is hidden on a phone and on touch.
- My Work's tabs are My Work, Upcoming, Boards and Standup. The Standup tab has seven day toggles (M T W T F S S),
  the report's range with back and forward arrows, Copy (the tab's primary button) and Edit text. The report is three
  bordered cards (8px radius, card fill, no shadow): Done, Planned and Blocked. A card's header has a state icon
  (check, circle, pause), the title, the count and its range on the right ("since Tue, Dec 1"); under a hairline the
  lines sit under muted board names. A line is a link to the item with the state icon, the name, and on Planned the
  date as an outline pill (4px radius; overdue in the overdue red). Only Done's check is coloured (the green solid).
  From 896px of tab width Done and Planned sit side by side and Blocked spans below; narrower, they stack. Blocked
  shows only when it has items. Copy puts Markdown on the clipboard (`## Done (since …)`, `**Board**`, `- item`), and
  Edit text shows that Markdown in a mono textarea. On a standup day the My Work tab starts with one bordered line
  (4px radius) above Focus: Standup today, Copy report (the same Markdown), Open and Close.
- My Work uses the same grammar. By date: Overdue first (red, only when it has items, always expanded), then Focus
  with a neutral bar, then date sections (Today green, This week blue, Next week purple, Later orange), On hold with a
  neutral bar (collapsed by default), and Without a date gray last. Other groupings put Focus first and On hold last.
- Focus is steady while My Work is open: it is picked on load, after the AI's first run, Plan my day and Shut down,
  not when a task is added or a row's status or priority changes, so a row stays in its section. Focus has no add row
  and nothing is pinned: no pin button, no pin marker, no **P** key.
- Each section that takes new tasks (Today, This week, Next week, Later, Without a date, a board on the Boards tab, a
  team under Group by Team) ends with an add row: + Add task, then chips for Board (not in a board section), Status,
  Date ("No date" when empty, in every section) and Priority, all pills (4px radius), then Add and a link-style
  More…. A chip with a value is filled (`bg-secondary`, foreground text, no border: `chipClass` in
  `my-work/add-row.ts`), so the Board chip is always filled and the Date chip is filled once it has a date; an empty
  chip keeps the outline and muted text. Status and Priority show once the name has text and only when the board has
  such a column; empty they read "Status" and "Priority", set they show the label in its soft colour, and a click
  opens the column's own label picker. Add (secondary, small, the ↵ icon) shows once the name has text and does what
  Enter does. Enter adds with the picks and the row keeps focus. Esc clears the name, a second Esc clears the picks. Narrow, the chips
  wrap under the name.
- A row's Status, Date or Priority slot on a board (or its subitems) with no such column is a muted "–" with a tooltip
  ("Roadmap has no Priority column"), not a button, wide layout only. A Status column titled "Priority" counts as the
  Priority column when the board has no priority-type column.
- New task is a small dialog: "New task" in muted text-xs, then the name (borderless, text-lg semibold, "Task name"),
  a Board / Group line of two compact pickers, and the fields as rows: the column's icon and title in muted text, then
  its own cell (Status as a solid fill, Priority soft) that opens its editor on click, with a hover fill. Five rows show,
  then a ghost "N more fields" button. I start in the first People column, so there is no "Assign to me" checkbox. The
  footer has a "Create another" checkbox on the left, Cancel (outline) and Create task (primary) on the right.
- Google Calendar events in My Work are rows among the items, on a faint muted fill: a "Mark done" button where
  the checkbox sits (a circle, a check on hover, as on a task), the title under Item, a calendar icon and the
  calendar's name (muted) under Board, and the start as a muted outline
  pill under Date ("14:00" or "All day" in Today; "Tue 14:00" or "Tue · All day" in later sections). Status and
  Priority stay empty; narrow, it's one line (title, start, calendar). No Google colours and no status or menu. The
  title is a link that opens the event in Google Calendar in a new tab. Mark done hides the event from My Work (the
  toast "Marked done" has Undo) and changes nothing in Google Calendar. A failure is one
  quiet row ("Reconnect Google Calendar" or "Couldn't load your calendar" with Retry).
- The Calendar view's header has a ghost sync button with the calendar-sync icon. Off it reads "Sync to Google
  Calendar"; on, "Syncing to Dana's 'Launch' calendar · 5m ago"; paused, "Paused: reconnect Google Calendar". The label
  truncates, and below 768px it is a 44px icon button.

## The site

The landing page, `/contact`, the legal pages (`/privacy`, `/terms`, `/dpa`), the answer pages and the `/vs` pages (`app/(site)`) share the
app's tokens, type and ban list, with these additions.

- **Light only.** The site ignores the appearance setting (`forcedTheme`).
- **The board is the brand.** Each section opens with a 4px × 40px bar and a 13px label in one label colour, like a
  group: Agents and the agent inside Tuesday purple, Sales and What's next teal, What's in the box and Columns blue,
  Case study violet, Pricing indigo, Move from monday and Self-host or cloud gray, Pagetrail cyan, FAQ pink.
  These skip the status hues, as group colours do (`SectionHead`, `components/site/section-head.tsx`).
- **One saturated field:** `site-blue`, behind the final call. Its `-on` pair is in `tokens.test.ts`.
- **Status colours (green, orange, red) appear only inside the demos** and the column types' sample cells, where
  they carry data.
- **Display sizes:** `--site-display` (40, 60, 76px) for the one H1 at weight 700, `--site-title` (28, 40px) for
  section titles at 700, `--site-lede` (19, 22px). Body 17px, text near 65 characters wide. Hanken Grotesk only.
- **Demos** (`components/site/demos/`) are built in code from the app's tokens, play once when 40% visible, never
  loop, use transform and opacity for movement, and colour transitions only on cells whose value changes
  (150–400ms a change), in fixed-height frames, and show their final state under reduced motion. Page text never
  fades in.
- Radii 4px and 8px; no shadows on page content. Targets are 44px.
- **Section rhythm:** sections are 96px top and bottom (128px from 768px) with a hairline between them. A same-colour
  pair (Agents and the agent inside Tuesday; What's in the box and Columns) is one story: no line, a short gap. A
  section that ends on a demo keeps 80px (112px) below it, as the demo's Replay row adds the rest.
- **Sales** (`components/site/sales-slider.tsx`) is a slider: three step tabs (number, title and text in three equal
  columns from 768px; below, a numbered row of 44px targets with the chosen step's title and text above the stage) over
  one full-width stage of fixed height per breakpoint, which slides between three coded demos (Replies labelled,
  a reply becoming an item, answering from the item) like What's in the box's groups: 250ms, transform only,
  clipped to the content column. Each tab has a 2px track on top that fills in teal (scaleX) while its demo plays.
  At 40% visible the first demo plays; as each ends the slider moves on by itself, once through, and stops on the last.
  A click, key press or keyboard focus inside stops that for good; a mouse over it holds it. Reduced motion: steps
  switch at once, demos show their end, the active track is full and nothing moves by itself.
- **What's in the box** has seven groups, coloured like board groups: Plan blue, Stay on top gray, Automate purple,
  Sales email cyan, Collect teal, Docs and files indigo, Connect pink. The group tabs scroll sideways when they don't
  fit. It switches one group at a time: the new group slides in a full width from its side (250ms,
  transform only, clipped to the content column), so its text moves but never fades. Reduced motion switches at once.
- **Case study** (`components/site/case-study-section.tsx`), after Columns: five stories about how the maker's other
  company works, in a sidebar-style tab list beside one pane each. A pane holds the problem, how it was set up, what is
  no longer done by hand, and a still picture under a gray "Sample" label. From 768px the panes share one cell, so
  switching never moves the page; below that they stack. No motion. Its own page under `/customers` has one section per story, then
  "What it adds up to". Real board names and labels, invented values, no results.
- **Top bar** (`components/site/site-nav.tsx`): four section anchors, Case study, Compare and Contact, on one line from
  1024px (links are 8px apart inside until 1280px, then 12px). The FAQ and About are in the footer.
- **About** (`app/(site)/about`, words in `components/site/about.ts`): the H1, one answer and the board's screenshot; the
  maker's note beside an item's Activity tab; the promises drawn as a board (group blue, every status Done, each linked to
  the page that makes it); the maker's other company (violet) and Pagetrail (cyan), each with its still picture; then "Talk
  to us" on `site-blue`, with the contact form first and the trial second. The founder's note on the landing page has an
  outline button to it.
- **Pagetrail** (`components/site/pagetrail.tsx`), the owner's other product, has text on the left and a still picture
  (no animation) on the right: reading time per page as bars, then the item added in Tuesday. What isn't built yet sits
  under a "Coming soon" label.
- **The footer** has the mark, one line and "Made by Almog Koren" on the left, and three titled groups of links (Product,
  Compare, More) on the right. The company name, the licence, Privacy and Terms are in a last row under a hairline. On
  phones the groups sit two to a row.
- **Contact** (`/contact`, `components/site/contact.tsx`) has the title "Talk to us", one line and the address on the
  left, and the contact form on the right: the public form's own view without its heading, band or a card, at the
  site's sizes (labels and fields 16px at every width, fields and buttons 44px tall). No form: the address alone. The
  nav and the footer's More group link to it, and so do the Enterprise line under pricing and a line under the FAQ.
- **The /vs pages** (`/vs/monday`, `/vs/asana`, `/vs/clickup`, `/vs/trello`, `/vs/notion`) share the site's tokens and rules
  above: light only, the same section heads, type sizes, radii and ban list. "Prices checked <date>" and the trademark
  line sit under the table in 13px muted text.
- **The answer pages** (`/pricing`, `/self-hosted`, `/mcp-server`, `/sales-email`, `/open-source-monday-alternative`,
  `components/site/guide-page.tsx`) are one layout: the H1 at `--site-display`, the two-sentence answer in the lede size, a
  join button, then sections under hairlines (a section with a screen is two columns from `lg`), the FAQ as the landing
  page's disclosures, two or three related links and an "Updated <date>" line. No new colours and no demos.

## Components

- Tabs: one style, underlined text tabs (`components/ui/tabs.tsx`; the board's view tabs look the same). Muted text,
  the active tab in full ink with a 2px primary underline. No pill tabs.
- Selects: lists of a few fixed choices use `components/ui/select.tsx` (styled like Input, list like a menu). Pickers
  that need search, groups or typed values use `components/ui/combobox.tsx` (Popover + cmdk): 32px rows, group headings,
  a check on the chosen row, a colour dot for status and priority labels, and search from 8 options. The automation
  sentence's blanks are Comboboxes with an underlined inline trigger. Public forms use the same `Select` for
  single-choice and draw the rest in the form's accent (`forms/form-controls.tsx`): bordered option rows with a drawn
  checkbox, rating stars, a file drop zone, the accent focus ring. Each keeps a real input underneath, so answers post
  as plain FormData. Dates stay the browser's date picker; board cells use the app's calendar (`components/ui/calendar.tsx`). Nothing uses a native `<select>`. The e2e specs pick with
  `pickOption` (`e2e/helpers.ts`), not `selectOption`.
- Full-screen surfaces: the form builder (the board's Form tab) and the Automations center (a full-window dialog from
  Automate). The center has a top bar, a left nav in the sidebar's colours and a main area at most 56rem wide; below
  768px the nav becomes the underlined tabs.
- The file viewer (`files/file-viewer.tsx`) is a dialog on `background`, up to 64rem wide with 32px left around it, full
  screen on a phone. Its 48px header has the file's name (text-sm semibold), then size and date in muted `text-xs`, and
  on the right Edit (Markdown only), Download and Close as ghost buttons. Editing adds a second row: the Live | Markdown
  switch, Cancel and Save. Text sits in a 48rem column; tables, images and PDFs use the full width.
- Command palette (`components/shell/command-palette.tsx`): ⌘K or Ctrl+K anywhere, `/` outside text fields, menus and
  dialogs, or the sidebar's Search row open one dialog (8px corners, 40rem wide, the screen less 2rem on a phone, 64px
  from the top and 96px from 640px), with the field "Search boards, items and docs, or run a command" and a list up to
  28rem tall. Empty, it shows Recent (the last five boards, docs, folders, workspaces and items opened through it;
  boards and docs also when visited) then Commands. Typing shows Boards, Docs, Workspaces and folders (six each,
  matched in the browser, title start first), Items (from two characters, eight rows, then "Show N more") and Commands.
  A group heading is a 4 × 16px bar in the group's colour, then the title in muted `text-xs`: Recent and Commands gray,
  Boards blue, Docs indigo, Workspaces and folders teal, Items purple. A row is 36px (44px on a touch screen, 4px
  radius): the board's, folder's or workspace's own icon in its colour (a muted Lucide icon for a doc, an item or a
  command), the title, then a muted `text-xs` hint (where it lives, "Studio / Q1"; "Workspace" for a workspace; the
  board's name for an item). An item ends with its status as a solid pill (`h-5`, 4px radius, `text-xs` medium); it has
  none when the board has no Status column or the item no value. Enter or a click opens; ⌘Enter or a ⌘-click opens in a
  new tab and keeps the palette open. "Searching…" shows until an item answer lands and "Couldn't search items." on a
  failure. With no match, "Nothing matches “query”." sits above the Commands group, which lists every command.
- ⌘Z (Ctrl+Z) outside a text field undoes your last change: a cell edit, rename or move on a board, a delete with an
  Undo toast, marking a task done in My Work. A toast says "Undid: changed Status on Press kit", or the reason when
  it can't. There is no redo, and a text field keeps its own undo.
- Narrow screens: below 768px (`md`) the sidebar becomes a left sheet opened from a top bar with the page title. Pages
  keep a 16px side gutter, and My Work rows switch to two lines when the list is narrower than 64rem.
- The Table view is a list below 768px (`board/list/board-list.tsx`, chosen by `usePhone`; the table is also hidden by
  CSS on the other side of 768px, so a phone never paints it). The toolbar is unchanged; below 640px the board header's New group button moves into the board menu, so the
  board's name keeps its room. Rows run in 16px gutters under
  a group header, and nothing selects, drags or edits a cell in place:
  - Group header: 48px. An `h2` wraps a 44px collapse button holding the chevron, the group name in its colour
    (`text-sm`, semibold, truncated) and a muted `text-xs` count ("3 items"). Collapse is shared with the table.
  - Item row: 44px and one line, one button that opens the item panel, with the group bar down its left edge: the name
    (`text-sm`, truncated, takes the room that's left), then at the right the date and the status pill (both `text-xs`;
    a date past due stays red; a Timeline shows as short text such as "Dec 8 – 12"; the pill is at most 112px wide). A
    field with no value is left out. Only the board's first status and date columns show; people, the subitem count and
    the update count are in the item panel, and subitems are never expanded.
  - Add row: 44px, "+ Add item" under each group, with the group bar. New item in the toolbar creates the item and opens
    its panel. There is no selection, bulk bar, row menu or drag. Crossing 768px swaps the table and the list and loses
    the scroll position; the open item stays open.
- Touch: sidebar rows (and the team menu, Search and the automations list) are 32px with a mouse and 44px on a
  touch screen (`pointer-coarse:h-11`), as are public form fields. The small icon buttons inside sidebar rows (new
  board, change icon, add doc) stay 20–24px; they are the one known gap in the 44px rule.
- Touch, boards and My Work: on a coarse pointer the table keeps 40px rows but the checkbox and the subitem toggle
  get 44px hit areas, the drag handle is hidden, and the add row's indent grows (74px to 96px) so it lines up with
  the names. The item panel's header buttons (Expand, Copy for AI, Delete, Close) are 44px. In My Work the mark-done,
  snooze, add-subitem and open buttons are 44px and always visible, as are the add row's label and board chips and its
  More… link; a wide row grows to 44px. The mark-done button overhangs its 40px column by 2px a side. Plan my day and Shut
  down stay 32px.

- Settings → Connected apps: one card per AI client (name, where it runs, connection status with a green dot when
  connected). A card opens a right sheet with numbered steps (a neutral circled number, the step, its copy block)
  ending in the connection check. No brand logos.

## Empty states

- Full-page empties (Inbox, My Work, a board without groups, a kanban without items, an empty workspace) are centred: a small picture,
  the message in full ink, a muted hint, one outline button. Empty sections inside a page stay one muted line.
- Pictures (`components/empty-art.tsx`) are 144 × 96 SVGs drawn in tokens (`--card`, `--muted`, the muted ink for
  outlines) with one accent from `label-colors.ts` (blue for an unread dot or a group bar, green for done). They
  play once on mount, under a second, with transform and opacity only, and show their end state under reduced
  motion. No gradients, no emoji, no shadows; the picture is `aria-hidden`.
- **Exports.** A board's menu has Export to CSV (Lucide Download) after Copy link. A doc's header has a ghost "Export" with
  Markdown (.md) and PDF; PDF opens the doc's print page (always light, title and text only) and the browser's print
  dialog. Settings → Team has "Export everything" above Delete this team: a muted paragraph, the checkbox "Include
  uploaded files" with their count and size, and an outline button.
- First run: My Work for a team with no workspaces and no items anywhere (`my-work/first-run.tsx`) replaces "Nothing
  due." (and Today's add row). The heading is "Start your first board" (`h2`, `text-xl` semibold) over the muted
  line "Pick a way in. You can do the others later.". Then one 8px-radius bordered list with hairlines between rows, no
  shadow. Each row is the whole target, at least 64px, and holds a 16px Lucide icon, the title (`text-sm`, medium), a
  muted `text-xs` line and a chevron, in this order: Import from monday (FileUp, "Bring a board in from an Excel or
  CSV export."), Start with a sample board (LayoutGrid, "A small product launch, to see how boards work."), Connect
  your AI (Plug, "Let Claude, Cursor or Codex work on your boards."). Import is for admins, so a member sees two rows.
  Under the list is a link-style "Start with an empty board" (44px on touch). The landing page's board demo
  (`HeroBoardDemo` with `compact`: no Owner or Due columns, no Replay) plays once beside the choices from 1280px
  (`xl`), and under them below it, at the app's type scale, as decoration (`aria-hidden`, `inert`). While a choice
  runs, the others dim and its line reads "Building your board…", "Opening import…" or "Making your board…"; a
  failure shows a toast and keeps whatever was made.
- "Today is clear." (with `ClearArt`, three lines that grow and end in green checks) replaces Today's one-line empty
  only after you finish a task in this session, while other sections still have tasks.

## Icons

- Lucide, 16px, only on actions and navigation. Never in tinted squares. No emoji as icons. The one other place is the
  Zap before an automation's name in an item's activity.

## Copy

- Buttons are a verb plus an object: "New item", "Clear view", "Open a board".
- Errors are plain: what happened and what to do.
- Empty states say what's missing and offer one action ("Nothing in your Inbox." with Open My Work; "Nothing due."
  with Open a board; "No items yet." pointing at New item).
- Never "seamless", "unlock" or "supercharge".

## Never

- Gradients or gradient text.
- Glass (backdrop blur).
- Emoji as icons.
- Cards inside cards.
- Decorative shadows.
- Coloured stripes on cards that carry no data.
- Stat-strip headers (rows of number tiles).
- Fade-up on load.
