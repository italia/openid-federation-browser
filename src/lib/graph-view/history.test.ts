import { describe, expect, it } from "vitest";
import { GraphEdge, GraphNode } from "../graph-data/types";
import {
  canRedoHistory,
  canUndoHistory,
  emptyViewHistory,
  pushViewCommand,
  redoHistory,
  undoHistory,
  VIEW_HISTORY_LIMIT,
} from "./history";

const point = (x: number, y: number) => ({ x, y });

const move = (id: string, fromX: number, toX: number) => ({
  kind: "move" as const,
  changes: [{ id, from: point(fromX, 0), to: point(toX, 0) }],
});

describe("view history", () => {
  it("undoes and redoes the latest command", () => {
    const history = pushViewCommand(emptyViewHistory(), move("a", 0, 10));
    expect(canUndoHistory(history)).toBe(true);
    expect(canRedoHistory(history)).toBe(false);

    const undone = undoHistory(history);
    expect(undone?.command).toEqual(move("a", 0, 10));
    expect(undone?.history.cursor).toBe(0);
    expect(undone?.history.entries).toHaveLength(1);
    expect(canUndoHistory(undone!.history)).toBe(false);
    expect(canRedoHistory(undone!.history)).toBe(true);

    const redone = redoHistory(undone!.history);
    expect(redone?.command).toEqual(move("a", 0, 10));
    expect(canRedoHistory(redone!.history)).toBe(false);
    expect(canUndoHistory(redone!.history)).toBe(true);
  });

  it("drops the redo branch when a new command arrives", () => {
    let history = pushViewCommand(emptyViewHistory(), move("a", 0, 1));
    history = pushViewCommand(history, move("a", 1, 2));
    const undone = undoHistory(history);
    history = pushViewCommand(undone!.history, move("b", 0, 4));
    expect(canRedoHistory(history)).toBe(false);
    expect(
      history.entries.map(
        (entry) => entry.kind === "move" && entry.changes[0].id,
      ),
    ).toEqual(["a", "b"]);
  });

  it("keeps at most the history limit", () => {
    let history = emptyViewHistory();
    for (let index = 0; index < VIEW_HISTORY_LIMIT + 1; index += 1)
      history = pushViewCommand(history, move("n", index, index + 1));
    expect(history.entries).toHaveLength(VIEW_HISTORY_LIMIT);
    expect(history.cursor).toBe(VIEW_HISTORY_LIMIT);
    const oldest = history.entries[0];
    expect(oldest.kind === "move" && oldest.changes[0].from.x).toBe(1);
  });

  it("ignores an empty move and an empty removal", () => {
    const history = emptyViewHistory();
    expect(pushViewCommand(history, { kind: "move", changes: [] })).toBe(
      history,
    );
    expect(
      pushViewCommand(history, {
        kind: "remove",
        nodes: [],
        edges: [],
        positions: [],
      }),
    ).toBe(history);
    expect(undoHistory(history)).toBeUndefined();
    expect(redoHistory(history)).toBeUndefined();
  });

  it("keeps a removal available for redo", () => {
    const node = { id: "https://a.example", label: "A" } as GraphNode;
    const edge = {
      id: "e",
      source: node.id,
      target: "https://b.example",
      label: "",
    } as GraphEdge;
    const history = pushViewCommand(emptyViewHistory(), {
      kind: "remove",
      nodes: [node],
      edges: [edge],
      positions: [{ id: node.id, at: point(3, 4) }],
    });
    const undone = undoHistory(history);
    expect(undone?.command).toMatchObject({
      kind: "remove",
      nodes: [node],
      edges: [edge],
    });
    expect(undone?.history.entries).toHaveLength(1);
    expect(undone?.history.cursor).toBe(0);
    expect(redoHistory(undone!.history)?.history.cursor).toBe(1);
  });
});
