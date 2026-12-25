// Client-safe types derived from core action outputs. Import these, never core's runtime, in Client Components.
import type { ActionOutput } from "@tuesday/core";

export type BoardDetail = ActionOutput<"boards.get">;
export type Group = BoardDetail["groups"][number];
export type Column = BoardDetail["columns"][number];
export type Item = ActionOutput<"items.list">["items"][number];
export type Member = ActionOutput<"members.list">["members"][number];
export type Comment = ActionOutput<"comments.list">["comments"][number];
export type ActivityEntry = ActionOutput<"activity.list">["entries"][number];
export type FileInfo = ActionOutput<"files.list">["files"][number];
export type ItemEmails = ActionOutput<"emails.list">;
export type EmailThread = ItemEmails["threads"][number];
export type Email = EmailThread["messages"][number];
export type FolderContents = ActionOutput<"folders.get">;
export type WorkspaceContents = ActionOutput<"workspaces.get">;
export type WorkspaceFolder = WorkspaceContents["folders"][number];
export type WorkspaceOverview = ActionOutput<"workspaces.overview">;
export type AttentionItem = WorkspaceOverview["needsAttention"]["items"][number];
export type OverviewActivity = WorkspaceOverview["activity"][number];
export type BoardSummary = FolderContents["boards"][number];
export type StatusSummary = NonNullable<BoardSummary["status"]>;
export type DocDetail = ActionOutput<"docs.get">;
export type DocSummary = ActionOutput<"docs.list">["docs"][number];
export type Place = ActionOutput<"locations.search">["results"][number];
export type GoalProgress = ActionOutput<"goals.progress">["goals"][number];
/** A goal on another board that counts this one (goals.forBoard). */
export type BoardGoal = ActionOutput<"goals.forBoard">["goals"][number];
export type ImportPreview = ActionOutput<"import.start">;
export type ImportStatus = ActionOutput<"import.step">;

// Folders and boards in one parent (a folder, or null for the workspace's top) share one position order.
export interface SidebarBoard { id: string; name: string; icon: string; color: string; folderId: string | null; position: number; createdAt: string }
export interface SidebarFolder { id: string; name: string; icon: string; color: string; parentId: string | null; position: number; createdAt: string }
export interface SidebarDoc { id: string; title: string; folderId: string | null }
export interface SidebarFile { id: string; name: string; folderId: string | null; downloadPath: string }
export interface SidebarWorkspace {
  id: string; name: string; icon: string; color: string;
  /** The team's shared workspace order (workspace-order.ts). */
  position: number; createdAt: string;
  boards: SidebarBoard[]; folders: SidebarFolder[]; docs: SidebarDoc[]; files: SidebarFile[];
}
export type ItemLink = ActionOutput<"docs.links">["links"][number];
export type Automation = ActionOutput<"automations.list">["automations"][number];
export type AutomationDetail = ActionOutput<"automations.get">;
export type AutomationRun = ActionOutput<"automations.runs">["runs"][number];
export type Form = ActionOutput<"forms.list">["forms"][number];
