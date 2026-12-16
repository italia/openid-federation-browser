import React, { forwardRef } from "react";
import {
  GraphViewportHandle,
  ViewEdge,
  ViewEngineId,
  ViewMoveChange,
  ViewNode,
} from "../../lib/graph-view/types";
import { ReagraphStage } from "./ReagraphStage";
import { SigmaStage } from "./SigmaStage";

export interface GraphStageProps {
  engine: ViewEngineId;
  nodes: ViewNode[];
  edges: ViewEdge[];
  selections: string[];
  actives: string[];
  logosVisible: boolean;
  onNodeClick: (id: string) => void;
  onNodeDoubleClick: (id: string) => boolean;
  onCanvasClick: () => void;
  onNodeContextMenu: (id: string) => void;
  onEdgeContextMenu: (id: string) => void;
  onLassoEnd: (ids: string[]) => void;
  onViewCommit?: (changes: ViewMoveChange[]) => void;
}

export const GraphStage = forwardRef<GraphViewportHandle, GraphStageProps>(
  function GraphStage({ engine, ...props }, ref) {
    if (engine === "reagraph") return <ReagraphStage ref={ref} {...props} />;
    return <SigmaStage ref={ref} {...props} />;
  },
);
