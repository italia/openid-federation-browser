import { GraphEdge, GraphNode } from "../graph-data/types";
import { EntityType } from "../openid-federation/types";
import { cleanEntityID, sameEntity } from "../utils";
import { defaultNodeIcon } from "./defaultIcon";
import { ViewEdge, ViewNode } from "./types";

/** Below this size every loaded entity stays on the canvas. */
export const COLLAPSE_AT = 40;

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

const childrenOf = (edges: GraphEdge[], id: string): string[] =>
  edges
    .filter((edge) => sameEntity(edge.source, id))
    .map((edge) => edge.target);

export const collapsedParentIds = (
  nodes: GraphNode[],
  edges: GraphEdge[],
  expanded: readonly string[],
): Set<string> => {
  if (nodes.length < COLLAPSE_AT) return new Set();
  const open = new Set(expanded.map((id) => cleanEntityID(id)));
  const parents = new Set<string>();
  for (const node of nodes) {
    const type = nodeEntityType(node);
    if (!type || !PARENT_TYPES.has(type)) continue;
    if (childrenOf(edges, node.id).length === 0) continue;
    if (open.has(cleanEntityID(node.id))) continue;
    parents.add(cleanEntityID(node.id));
  }
  return parents;
};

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
  const node = nodes.find((item) => sameEntity(item.id, id));
  if (!node) return false;
  const type = nodeEntityType(node);
  if (!type || !PARENT_TYPES.has(type)) return false;
  return childrenOf(edges, node.id).some((childId) => {
    const child = nodes.find((item) => sameEntity(item.id, childId));
    if (!child) return false;
    const childType = nodeEntityType(child);
    return !childType || !PARENT_TYPES.has(childType);
  });
};

export const clusteringActive = (
  nodes: GraphNode[],
  edges: GraphEdge[],
): boolean => nodes.some((node) => isClusterParent(nodes, edges, node.id));

export const projectVisible = (
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: { expanded: readonly string[]; logos: boolean; showLabels: boolean },
): { nodes: ViewNode[]; edges: ViewEdge[] } => {
  const collapsed = collapsedParentIds(nodes, edges, options.expanded);
  const hidden = new Set<string>();

  if (collapsed.size > 0) {
    for (const edge of edges) {
      if (!collapsed.has(cleanEntityID(edge.source))) continue;
      const target = nodes.find((node) => sameEntity(node.id, edge.target));
      if (!target) continue;
      const targetType = nodeEntityType(target);
      if (targetType && PARENT_TYPES.has(targetType)) continue;
      hidden.add(cleanEntityID(edge.target));
    }
  }

  const visibleNodes: ViewNode[] = [];
  for (const node of nodes) {
    if (hidden.has(cleanEntityID(node.id))) continue;
    const hiddenChildren = childrenOf(edges, node.id).filter((child) =>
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
