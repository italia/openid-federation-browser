import { Graph, GraphEdge, GraphNode } from "../graph-data/types";
import { EntityType } from "../openid-federation/types";
import { nodeEntityType, nodeIcon } from "./project";
import { SessionIndex } from "./types";

export const isSessionIndex = (value: unknown): value is SessionIndex =>
  typeof value === "object" &&
  value !== null &&
  (value as SessionIndex).kind === "index" &&
  Array.isArray((value as SessionIndex).nodes);

export const toSessionIndex = (graph: Graph): SessionIndex => ({
  kind: "index",
  nodes: graph.nodes.map((node) => ({
    id: node.id,
    label: node.label,
    fill: node.fill,
    entityType: nodeEntityType(node),
    icon: nodeIcon(node),
  })),
  edges: graph.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.label,
    fill: edge.fill,
  })),
});

export const indexToGraph = (index: SessionIndex): Graph => ({
  nodes: index.nodes.map(
    (node) =>
      ({
        id: node.id,
        label: node.label,
        fill: node.fill,
        entityType: node.entityType as EntityType | undefined,
        icon: node.icon,
      }) as GraphNode,
  ),
  edges: index.edges.map(
    (edge) =>
      ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        fill: edge.fill,
      }) as GraphEdge,
  ),
});

export const slimGraph = (graph: Graph): Graph =>
  indexToGraph(toSessionIndex(graph));
