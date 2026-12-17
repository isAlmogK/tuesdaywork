import { expect, test } from "vitest";
import { boardGroups, boardLabel, filterBoards, type BoardOption } from "./board-picker";

const board = (id: string, name: string, workspaceName: string, teamId = "t1", teamName = "Harbor"): BoardOption =>
  ({ id, name, workspaceName, teamId, teamName });
const BOARDS = [
  board("b1", "Launch", "Marketing"), board("b2", "Sprint", "Engineering"),
  board("b3", "Hiring", "People", "t2", "Cedar Dev"), board("b4", "Launch plan", "Studio", "t2", "Cedar Dev"),
];

test("the board picker finds boards by board, workspace or team name, any case, every word", () => {
  expect(filterBoards(BOARDS, "").map((b) => b.id)).toEqual(["b1", "b2", "b3", "b4"]);
  expect(filterBoards(BOARDS, "  launch ").map((b) => b.id)).toEqual(["b1", "b4"]);
  expect(filterBoards(BOARDS, "engin").map((b) => b.id)).toEqual(["b2"]);
  expect(filterBoards(BOARDS, "cedar").map((b) => b.id)).toEqual(["b3", "b4"]);
  expect(filterBoards(BOARDS, "cedar launch").map((b) => b.id)).toEqual(["b4"]);
  expect(filterBoards(BOARDS, "nothing")).toEqual([]);
});

test("rows read Workspace / Board, grouped by team only when there are 2+ teams", () => {
  expect(boardLabel(BOARDS[0]!)).toBe("Marketing / Launch");
  expect(boardGroups(BOARDS).map((g) => [g.heading, g.boards.map((b) => b.id)])).toEqual([["Harbor", ["b1", "b2"]], ["Cedar Dev", ["b3", "b4"]]]);
  expect(boardGroups(BOARDS.slice(0, 2)).map((g) => [g.heading, g.boards.length])).toEqual([[undefined, 2]]);
  // Filtering to one team's boards keeps its heading: the user has two teams.
  expect(boardGroups(filterBoards(BOARDS, "hiring"), true).map((g) => g.heading)).toEqual(["Cedar Dev"]);
});
