import type { ActionOutput } from "@tuesday/core";
import type { MergedMyWork } from "@tuesday/core/my-work-merge";
import type { Item } from "@/lib/types";

/** My Work across the user's teams: items, focus and boards carry their team. */
export type MyWork = MergedMyWork<ActionOutput<"myWork.get">>;
export type MyWorkItem = MyWork["items"][number];
export type GroupBy = "date" | "priority" | "status" | "team";

/** The board cell editors take an Item; My Work rows have everything they read (no cell reads the comment count). */
export const asItem = (i: MyWorkItem): Item => ({
  id: i.id, boardId: i.boardId, groupId: i.groupId, parentId: i.parentId, name: i.name, position: 0, values: i.values, createdAt: "", updatedAt: "", createdBy: null,
  commentCount: 0,
});
