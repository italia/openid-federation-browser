import { GraphEdge, GraphNode } from "../graph-data/types";
import { EntityType } from "../openid-federation/types";
import { cleanEntityID } from "../utils";
import { defaultNodeIcon } from "./defaultIcon";
import { ViewEdge, ViewNode } from "./types";

/** Below this size every loaded entity stays on the canvas. */
export const COLLAPSE_AT = 40;

/**
 * A name filter may pull at most this many matches out of a cluster.
 * A wider filter leaves the group folded; the pin still extracts one entity.
 */
export const REVEAL_AT = 24;

const PARENT_TYPES = new Set<EntityType>([
  EntityType.Anchor,
  EntityType.Intermediate,
]);

export const nodeEntityType = (node: GraphNode): EntityType | undefined =>
  node.entityType || node.info?.type;

export const nodeIcon = (node: GraphNode): string | undefined =>
  node.icon ||
  node.info?.ec?.payload?.metadata?.federation_entity?.logo_uri ||
  undefined;

interface GraphLookups {
  byId: Map<string, GraphNode>;
  children: Map<string, string[]>;
}

const indexGraph = (nodes: GraphNode[], edges: GraphEdge[]): GraphLookups => {
  const byId = new Map<string, GraphNode>();
  for (const node of nodes) byId.set(cleanEntityID(node.id), node);
  const children = new Map<string, string[]>();
  for (const edge of edges) {
    const key = cleanEntityID(edge.source);
    const list = children.get(key);
    if (list) list.push(edge.target);
    else children.set(key, [edge.target]);
  }
  return { byId, children };
};

const childIds = (lookups: GraphLookups, id: string): readonly string[] =>
  lookups.children.get(cleanEntityID(id)) ?? [];

const collapsedFrom = (
  nodes: GraphNode[],
  lookups: GraphLookups,
  expanded: readonly string[],
): Set<string> => {
  if (nodes.length < COLLAPSE_AT) return new Set();
  const open = new Set(expanded.map((id) => cleanEntityID(id)));
  const parents = new Set<string>();
  for (const node of nodes) {
    const type = nodeEntityType(node);
    if (!type || !PARENT_TYPES.has(type)) continue;
    if (childIds(lookups, node.id).length === 0) continue;
    const key = cleanEntityID(node.id);
    if (open.has(key)) continue;
    parents.add(key);
  }
  return parents;
};

const isParentType = (node: GraphNode | undefined): boolean => {
  const type = node ? nodeEntityType(node) : undefined;
  return Boolean(type && PARENT_TYPES.has(type));
};

/** A parent that hides at least one direct entity which is not itself a parent. */
const clusterParent = (lookups: GraphLookups, id: string): boolean => {
  const node = lookups.byId.get(cleanEntityID(id));
  if (!isParentType(node)) return false;
  return childIds(lookups, id).some((childId) => {
    const child = lookups.byId.get(cleanEntityID(childId));
    return Boolean(child) && !isParentType(child);
  });
};

export const collapsedParentIds = (
  nodes: GraphNode[],
  edges: GraphEdge[],
  expanded: readonly string[],
): Set<string> => collapsedFrom(nodes, indexGraph(nodes, edges), expanded);

export const hasCollapsedChildren = (
  nodes: GraphNode[],
  edges: GraphEdge[],
  id: string,
  expanded: readonly string[],
): boolean => collapsedParentIds(nodes, edges, expanded).has(cleanEntityID(id));

/** A parent whose double-click hides or shows its direct non-parent children. */
export const isClusterParent = (
  nodes: GraphNode[],
  edges: GraphEdge[],
  id: string,
): boolean => {
  if (nodes.length < COLLAPSE_AT) return false;
  return clusterParent(indexGraph(nodes, edges), id);
};

export const clusteringActive = (
  nodes: GraphNode[],
  edges: GraphEdge[],
): boolean => {
  if (nodes.length < COLLAPSE_AT) return false;
  const lookups = indexGraph(nodes, edges);
  return nodes.some((node) => clusterParent(lookups, node.id));
};

/**
 * Entities a name filter should pull out of a cluster.
 * An empty query, or one that still matches a crowd, extracts nothing.
 */
export const revealFilter = (
  query: string,
  ids: readonly string[],
): string[] => {
  if (!query.trim()) return [];
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const key = cleanEntityID(id);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(key);
    if (unique.length > REVEAL_AT) return [];
  }
  return unique;
};

export const projectVisible = (
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: {
    expanded: readonly string[];
    revealed: readonly string[];
    logos: boolean;
    showLabels: boolean;
  },
): { nodes: ViewNode[]; edges: ViewEdge[] } => {
  const lookups = indexGraph(nodes, edges);
  const collapsed = collapsedFrom(nodes, lookups, options.expanded);
  const revealed = new Set(options.revealed.map((id) => cleanEntityID(id)));
  const expandedIds = new Set(options.expanded.map((id) => cleanEntityID(id)));
  const hidden = new Set<string>();

  if (collapsed.size > 0) {
    for (const edge of edges) {
      if (!collapsed.has(cleanEntityID(edge.source))) continue;
      const target = lookups.byId.get(cleanEntityID(edge.target));
      if (!target || isParentType(target)) continue;
      const targetId = cleanEntityID(edge.target);
      if (revealed.has(targetId)) continue;
      hidden.add(targetId);
    }
  }

  const opened = new Set<string>(expandedIds);
  for (const edge of edges) {
    if (!expandedIds.has(cleanEntityID(edge.source))) continue;
    const targetId = cleanEntityID(edge.target);
    if (hidden.has(targetId)) continue;
    const target = lookups.byId.get(targetId);
    if (!target || isParentType(target)) continue;
    opened.add(targetId);
  }

  const visibleNodes: ViewNode[] = [];
  for (const node of nodes) {
    if (hidden.has(cleanEntityID(node.id))) continue;
    const hiddenChildren = childIds(lookups, node.id).filter((child) =>
      hidden.has(cleanEntityID(child)),
    ).length;
    const icon = nodeIcon(node);
    visibleNodes.push({
      id: node.id,
      label: options.showLabels
        ? hiddenChildren > 0
          ? `${node.label} (${hiddenChildren})`
          : node.label
        : "",
      fill: node.fill || "#696969",
      icon: options.logos ? icon || defaultNodeIcon() : undefined,
      entityType: nodeEntityType(node),
      collapsedChildren: hiddenChildren || undefined,
      extracted: revealed.has(cleanEntityID(node.id)) || undefined,
      opened: opened.has(cleanEntityID(node.id)) || undefined,
    });
  }

  const visibleIds = new Set(
    visibleNodes.map((node) => cleanEntityID(node.id)),
  );
  const visibleEdges: ViewEdge[] = edges
    .filter(
      (edge) =>
        visibleIds.has(cleanEntityID(edge.source)) &&
        visibleIds.has(cleanEntityID(edge.target)),
    )
    .map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.label,
      fill: edge.fill,
    }));

  return { nodes: visibleNodes, edges: visibleEdges };
};
