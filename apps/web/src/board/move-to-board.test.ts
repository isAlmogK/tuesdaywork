import { describe, expect, it } from "vitest";
import { MOVE_BOARD_LIMIT, moveTitle, movedMessage, otherBoards } from "./move-to-board";

describe("move to another board", () => {
  it("names the one item in the dialog's title, or counts several", () => {
    expect(moveTitle(["Write the press page"])).toBe("Move “Write the press page” to another board");
    expect(moveTitle(["a", "b", "c"])).toBe("Move 3 items to another board");
  });

  it("says where the items went", () => {
    expect(movedMessage(1, "Launch")).toBe("Moved to Launch");
    expect(movedMessage(3, "Launch")).toBe("Moved 3 items to Launch");
  });

  it("moves at most 50 items at a time", () => {
    expect(MOVE_BOARD_LIMIT).toBe(50);
  });

  it("offers the same team's boards, without the one the items are on", () => {
    const board = (id: string, teamId: string) => ({ id, name: id, workspaceName: "Main", teamId, teamName: teamId });
    const boards = [board("here", "t1"), board("launch", "t1"), board("elsewhere", "t2")];
    expect(otherBoards(boards, "t1", "here").map((b) => b.id)).toEqual(["launch"]);
  });
});
