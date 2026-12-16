import { GraphEdge, GraphNode } from "../graph-data/types";
import { ViewMoveChange, ViewPoint } from "./types";

/** How many viewport commands stay in memory. */
export const VIEW_HISTORY_LIMIT = 33;

export interface ViewMove {
  kind: "move";
  changes: ViewMoveChange[];
}

export interface ViewRemoval {
  kind: "remove";
  nodes: GraphNode[];
  edges: GraphEdge[];
  positions: { id: string; at: ViewPoint }[];
}

export type ViewCommand = ViewMove | ViewRemoval;

export interface ViewHistory {
  entries: ViewCommand[];
  /** Commands before this index can be undone. Commands at and after it can be redone. */
  cursor: number;
}

export const emptyViewHistory = (): ViewHistory => ({ entries: [], cursor: 0 });

export const canUndoHistory = (history: ViewHistory) => history.cursor > 0;

export const canRedoHistory = (history: ViewHistory) =>
  history.cursor < history.entries.length;

const kept = (history: ViewHistory, command: ViewCommand): ViewHistory => {
  const entries = history.entries.slice(0, history.cursor);
  entries.push(command);
  const limited =
    entries.length > VIEW_HISTORY_LIMIT
      ? entries.slice(entries.length - VIEW_HISTORY_LIMIT)
      : entries;
  return { entries: limited, cursor: limited.length };
};

/** Drop the redo branch, append the command, and forget anything past the limit. */
export const pushViewCommand = (
  history: ViewHistory,
  command: ViewCommand,
): ViewHistory => {
  if (command.kind === "move" && command.changes.length === 0) return history;
  if (
    command.kind === "remove" &&
    command.nodes.length === 0 &&
    command.edges.length === 0
  )
    return history;
  return kept(history, command);
};

export const undoHistory = (
  history: ViewHistory,
): { history: ViewHistory; command: ViewCommand } | undefined => {
  if (!canUndoHistory(history)) return undefined;
  const cursor = history.cursor - 1;
  const command = history.entries.at(cursor);
  if (!command) return undefined;
  return {
    history: { entries: history.entries, cursor },
    command,
  };
};

export const redoHistory = (
  history: ViewHistory,
): { history: ViewHistory; command: ViewCommand } | undefined => {
  if (!canRedoHistory(history)) return undefined;
  const command = history.entries.at(history.cursor);
  if (!command) return undefined;
  return {
    history: { entries: history.entries, cursor: history.cursor + 1 },
    command,
  };
};
