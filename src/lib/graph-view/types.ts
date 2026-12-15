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
}

export interface ViewEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  fill?: string;
}

export interface GraphViewportHandle {
  arrange: (gapPx: number) => void;
  shrink: (gapPx: number) => void;
  center: () => void;
  exportImage: () => string | undefined;
  reset: () => void;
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
