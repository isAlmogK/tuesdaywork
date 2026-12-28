import type { z } from "zod";
import { activityList, activityUndo } from "./activity.ts";
import { automationsCheckMail, automationsCreateSenderItem } from "./automation-mail.ts";
import { automationsCreate, automationsDelete, automationsGet, automationsList, automationsRuns, automationsSetEnabled, automationsUpdate } from "./automations.ts";
import {
  calendarConnect, calendarDisconnect, calendarEvents, calendarSetCalendars, calendarSetEventDone, calendarStatus, calendarSyncDisable, calendarSyncEnable, calendarSyncGet,
} from "./calendar.ts";
import { boardsCreate, boardsDelete, boardsGet, boardsList, boardsUpdate } from "./boards.ts";
import { columnsConvertToPriority, columnsCreate, columnsDelete, columnsUpdate } from "./columns.ts";
import { commentsCreate, commentsList } from "./comments.ts";
import { connectionsDisconnect, connectionsList } from "./connections.ts";
import { docsCreate, docsDelete, docsGet, docsLinks, docsList, docsUpdate } from "./docs.ts";
import { filesCreate, filesDelete, filesGet, filesGetText, filesList, filesUpdateText, filesUpload } from "./files.ts";
import { foldersGet } from "./folder-contents.ts";
import { workspacesGet } from "./workspace-contents.ts";
import { workspacesOverview } from "./workspace-overview.ts";
import { formsAddQuestion, formsCreate, formsDelete, formsGet, formsList, formsPublish, formsRegenerateToken, formsUpdate } from "./forms.ts";
import { foldersCreate, foldersDelete, foldersList, foldersUpdate } from "./folders.ts";
import { boardsExport, exportManifest, exportRecords } from "./export.ts";
import { goalsForBoard, goalsPreview, goalsProgress } from "./goals.ts";
import { groupsCreate, groupsDelete, groupsUpdate } from "./groups.ts";
import { importRun, importStart, importStatus, importStep, importUpload } from "./import.ts";
import { inboxClear, inboxCount, inboxList, inboxMarkRead, inboxSnooze } from "./inbox.ts";
import { locationsSearch } from "./locations.ts";
import {
  itemsBulkDelete, itemsBulkMove, itemsBulkUpdate, itemsCreate, itemsDelete, itemsGet, itemsList, itemsMove, itemsSearch, itemsUpdate,
} from "./items.ts";
import { emailsList, emailsRetry, emailsSend } from "./emails.ts";
import { lookupSourcesConnect, lookupSourcesDisconnect, lookupSourcesList, lookupSourcesTest, lookupSourcesUpdate } from "./lookup-sources.ts";
import { mailboxesConnect, mailboxesDisconnect, mailboxesList, mailboxesReadWarmupTag, mailboxesSetBoardDefault, mailboxesUpdate } from "./mailboxes.ts";
import { membersList } from "./members.ts";
import { itemsMoveToBoard } from "./move-to-board.ts";
import { myWorkAcceptPlan, myWorkGet, myWorkHideBoard, myWorkPlanDay, myWorkQuickAdd, myWorkRefresh, myWorkShutdown, myWorkSnooze } from "./my-work.ts";
import { myWorkStandup } from "./my-work-standup.ts";
import { prefsGet, prefsUpdate } from "./prefs.ts";
import { repliesAddAsLead, repliesGet, repliesList, repliesMarkDone, repliesSetLabel } from "./replies.ts";
import { planGet } from "./plan.ts";
import { profileGet, profileRename } from "./profile.ts";
import { settingsGetAi, settingsGetTimeZone, settingsSetAiKey, settingsSetTimeZone } from "./settings.ts";
import { teamGet, teamRename } from "./team.ts";
import { tokensCreate, tokensList, tokensRemove, tokensRevoke } from "./tokens.ts";
import { workspacesCreate, workspacesDelete, workspacesList, workspacesUpdate } from "./workspaces.ts";

const all = [
  workspacesCreate, workspacesList, workspacesUpdate, workspacesDelete, workspacesGet, workspacesOverview,
  boardsCreate, boardsList, boardsGet, boardsUpdate, boardsDelete, boardsExport,
  exportManifest, exportRecords,
  groupsCreate, groupsUpdate, groupsDelete,
  columnsCreate, columnsUpdate, columnsConvertToPriority, columnsDelete,
  goalsProgress,
  goalsPreview,
  goalsForBoard,
  itemsCreate, itemsGet, itemsList, itemsSearch, itemsUpdate, itemsBulkUpdate, itemsBulkMove, itemsBulkDelete, itemsMove, itemsMoveToBoard, itemsDelete,
  commentsCreate, commentsList, activityList, activityUndo,
  membersList,
  tokensCreate, tokensList, tokensRevoke, tokensRemove,
  connectionsList, connectionsDisconnect,
  settingsGetAi, settingsSetAiKey, settingsGetTimeZone, settingsSetTimeZone,
  teamGet, teamRename, planGet,
  profileGet, profileRename,
  prefsGet, prefsUpdate,
  myWorkGet, myWorkSnooze, myWorkHideBoard, myWorkRefresh, myWorkPlanDay, myWorkAcceptPlan, myWorkShutdown, myWorkStandup, myWorkQuickAdd,
  inboxList, inboxCount, inboxMarkRead, inboxClear, inboxSnooze,
  foldersCreate, foldersUpdate, foldersDelete, foldersList,
  docsCreate, docsGet, docsList, docsUpdate, docsDelete, docsLinks,
  locationsSearch,
  filesCreate, filesUpload, filesList, filesGet, filesGetText, filesUpdateText, filesDelete, foldersGet,
  importUpload, importStart, importStatus, importStep, importRun,
  automationsList, automationsGet, automationsCreate, automationsUpdate, automationsSetEnabled, automationsDelete, automationsRuns, automationsCreateSenderItem, automationsCheckMail,
  formsList, formsGet, formsCreate, formsUpdate, formsPublish, formsAddQuestion, formsDelete, formsRegenerateToken,
  calendarConnect, calendarStatus, calendarSetCalendars, calendarEvents, calendarSetEventDone, calendarDisconnect,
  calendarSyncGet, calendarSyncEnable, calendarSyncDisable,
  mailboxesList, mailboxesConnect, mailboxesUpdate, mailboxesDisconnect, mailboxesSetBoardDefault, mailboxesReadWarmupTag,
  lookupSourcesList, lookupSourcesConnect, lookupSourcesUpdate, lookupSourcesDisconnect, lookupSourcesTest,
  emailsList, emailsSend, emailsRetry,
  repliesList, repliesGet, repliesMarkDone, repliesAddAsLead, repliesSetLabel,
] as const;

type Entry = (typeof all)[number];
export const actions = Object.fromEntries(all.map((a) => [a.name, a])) as { [A in Entry as A["name"]]: A };

type Registry = typeof actions;
export type ActionName = keyof Registry & string;
export type ActionInput<N extends ActionName> = Registry[N] extends { input: infer I extends z.ZodType } ? z.input<I> : never;
export type ActionOutput<N extends ActionName> = Registry[N] extends { output: infer O extends z.ZodType } ? z.output<O> : never;
