import { EntityType } from "../openid-federation/types";
import { ViewEngineId, ViewEdge, ViewNode } from "./types";

/**
 * Three.js builds a private sphere for every node. Past a few hundred the GPU
 * process aborts, and Chrome reports that abort as SIGTRAP.
 */
export const REAGRAPH_NODE_BUDGET = 300;

/** sigma shares a handful of buffers, so the ceiling can sit above a full federation load. */
export const SIGMA_NODE_BUDGET = 4000;

/**
 * Each distinct logo is decoded on Chrome's foreground thread pool. A burst
 * there is a SIGTRAP in ThreadPoolForeground, not a JavaScript exception.
 */
export const LOGO_BUDGET = 64;

export const MAX_PIXEL_RATIO = 1.5;

export const nodeBudget = (engine: ViewEngineId): number =>
  engine === "reagraph" ? REAGRAPH_NODE_BUDGET : SIGMA_NODE_BUDGET;

const rank = (node: ViewNode): number => {
  if (node.entityType === EntityType.Anchor) return 0;
  if (node.opened || node.extracted) return 1;
  if (node.entityType === EntityType.Intermediate) return 2;
  if (node.collapsedChildren) return 2;
  return 3;
};

/** Keeps the skeleton (anchors, then intermediates) when the renderer cannot draw every node. */
export const limitVisible = (
  nodes: ViewNode[],
  edges: ViewEdge[],
  budget: number,
): { nodes: ViewNode[]; edges: ViewEdge[]; omitted: number } => {
  if (budget < 1 || nodes.length <= budget) {
    return { nodes, edges, omitted: 0 };
  }
  const ranked = nodes
    .map((node, index) => ({ node, index, weight: rank(node) }))
    .sort((a, b) => a.weight - b.weight || a.index - b.index);
  const kept = new Set(ranked.slice(0, budget).map((item) => item.node.id));
  const visibleNodes = nodes.filter((node) => kept.has(node.id));
  const visibleEdges = edges.filter(
    (edge) => kept.has(edge.source) && kept.has(edge.target),
  );
  return {
    nodes: visibleNodes,
    edges: visibleEdges,
    omitted: nodes.length - visibleNodes.length,
  };
};
