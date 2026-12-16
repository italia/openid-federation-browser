import { EntityType } from "../openid-federation/types";

export type ViewEngineId = "sigma" | "reagraph";

export const DEFAULT_VIEW_ENGINE: ViewEngineId = "reagraph";

export const VIEW_ENGINES: { id: ViewEngineId; label: string }[] = [
  { id: "reagraph", label: "Three.js (legacy)" },
  { id: "sigma", label: "sigma" },
];

export interface ViewNode {
  id: string;
  label: string;
  fill: string;
  icon?: string;
  entityType?: EntityType;
  x?: number;
  y?: number;
  collapsedChildren?: number;
  /** Pulled out of a collapsed group so it can be selected. */
  extracted?: boolean;
  /** Shown because its cluster was expanded. Kept ahead of the skeleton. */
  opened?: boolean;
}

export interface ViewEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  fill?: string;
}

export type LayoutKind = "star" | "tree-down" | "tree-up";

export interface ViewPoint {
  x: number;
  y: number;
  z?: number;
}

export interface ViewMoveChange {
  id: string;
  from: ViewPoint;
  to: ViewPoint;
}

export interface GraphViewportHandle {
  /**
   * Spread nodes until `gapPx` of screen space remains between them.
   * `record` stores the move for undo. Automatic layout after discovery passes false.
   */
  arrange: (gapPx: number, record?: boolean) => void;
  shrink: (gapPx: number) => void;
  arrangeLayout: (kind: LayoutKind, gapPx: number) => void;
  /** Drop pinned positions and lay the nodes out as they were on first load. */
  resetArrangement: () => void;
  center: () => void;
  exportImage: () => string | undefined;
  reset: () => void;
  capturePositions: () => Map<string, ViewPoint>;
  applyPositions: (points: ReadonlyMap<string, ViewPoint>) => void;
}

export interface SessionIndexNode {
  id: string;
  label: string;
  fill?: string;
  entityType?: EntityType;
  icon?: string;
}

export interface SessionIndexEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  fill?: string;
}

export interface SessionIndex {
  kind: "index";
  nodes: SessionIndexNode[];
  edges: SessionIndexEdge[];
}
