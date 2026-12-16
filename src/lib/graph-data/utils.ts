import { NodeInfo, SubordianteStatement } from "../openid-federation/types";
import { Graph, GraphNode, GraphEdge, EntityColor } from "./types";
import { cleanEntityID, sameEntity } from "../utils";

export const NEUTRAL_EDGE_FILL = "#c6c6c6";
export const INVALID_EDGE_FILL = "#B8252A";

/** A missing statement is neutral. Red is reserved for a statement that failed validation. */
export const statementFill = (
  statement: Pick<SubordianteStatement, "valid"> | undefined,
): string =>
  statement && !statement.valid ? INVALID_EDGE_FILL : NEUTRAL_EDGE_FILL;

export const edgePairKey = (source: string, target: string): string =>
  `${cleanEntityID(source)}\0${cleanEntityID(target)}`;

export const genNode = (node: NodeInfo): GraphNode => {
  return {
    id: node.ec.entity,
    label: node.ec.entity,
    fill: EntityColor[node.type],
    icon: node.ec.payload?.metadata?.federation_entity?.logo_uri,
    entityType: node.type,
    info: node,
  } as GraphNode;
};

export const genEdge = (parent: NodeInfo, child: NodeInfo): GraphEdge => {
  const edge = {
    id: `${parent.ec.entity}-${child.ec.entity}`,
    source: parent.ec.entity,
    target: child.ec.entity,
    label: `${parent.ec.entity}->${child.ec.entity}`,
    subStatement: child.ec.subordinates[parent.ec.entity],
    fill: NEUTRAL_EDGE_FILL,
  };

  edge.fill = statementFill(edge.subStatement);

  return edge as GraphEdge;
};

/** The node that was open when a discovery was queued. */
export type DiscoveryOrigin = {
  originId: string;
  /** The open node is the parent. Authority-hint loads set this false. */
  originIsParent: boolean;
};

/** An edge whose ends are the node ids already in the graph. */
export const edgeBetween = (parent: GraphNode, child: GraphNode): GraphEdge => {
  const detailed =
    parent.info?.ec && child.info?.ec
      ? genEdge(parent.info, child.info)
      : undefined;
  return {
    id: `${parent.id}-${child.id}`,
    source: parent.id,
    target: child.id,
    label: `${parent.id}->${child.id}`,
    fill: detailed?.fill ?? NEUTRAL_EDGE_FILL,
    subStatement: detailed?.subStatement,
  } as GraphEdge;
};

const nodeWithInfo = (nodes: GraphNode[], id: string): GraphNode | undefined =>
  nodes.find((node) => sameEntity(node.id, id) && node.info?.ec);

/**
 * Adds the discovered entity once, then the edge to the node that queued it.
 * Payloads may already have been dropped; the edge still uses the node ids.
 */
export const linkDiscovery = (
  current: Graph,
  discovered: Graph,
  discovery: string,
  origin: DiscoveryOrigin | undefined,
  byId?: Map<string, GraphNode>,
  linked?: Set<string>,
): Graph => {
  const index =
    byId ??
    new Map(current.nodes.map((node) => [cleanEntityID(node.id), node]));
  for (const node of discovered.nodes) {
    const key = cleanEntityID(node.id);
    if (index.has(key)) continue;
    current.nodes.push(node);
    index.set(key, node);
  }

  const discoveredNode = index.get(cleanEntityID(discovery));
  const originNode = origin
    ? index.get(cleanEntityID(origin.originId))
    : undefined;
  if (!discoveredNode || !origin || !originNode) return current;
  if (sameEntity(discoveredNode.id, originNode.id)) return current;

  if (discoveredNode.info)
    discoveredNode.info.istanciatedFrom = origin.originId;

  const parent = origin.originIsParent ? originNode : discoveredNode;
  const child = origin.originIsParent ? discoveredNode : originNode;
  const pairs =
    linked ??
    new Set(current.edges.map((edge) => edgePairKey(edge.source, edge.target)));
  const pair = edgePairKey(parent.id, child.id);
  if (pairs.has(pair)) return current;

  const parentInfo = parent.info?.ec
    ? parent
    : nodeWithInfo(discovered.nodes, parent.id);
  const childInfo = child.info?.ec
    ? child
    : nodeWithInfo(discovered.nodes, child.id);
  const edge = edgeBetween(
    { ...parent, info: parentInfo?.info ?? parent.info },
    { ...child, info: childInfo?.info ?? child.info },
  );
  current.edges.push(edge);
  pairs.add(pair);
  return current;
};

export const updateGraph = (node: NodeInfo, graph: Graph): Graph => {
  const alreadyExists = graph.nodes.find((n) =>
    sameEntity(n.id, node.ec.entity),
  );

  if (alreadyExists) return graph;

  const newGraphNode = genNode(node);
  const nodes = [...graph.nodes, newGraphNode];

  return { nodes, edges: graph.edges };
};

export const fromNodeInfo = (node: NodeInfo): Graph => {
  return { nodes: [genNode(node)], edges: [] };
};

export const removeNode = (graph: Graph, id: string): Graph => {
  const nodes = graph.nodes.filter(
    (node) => cleanEntityID(node.id) !== cleanEntityID(id),
  );
  const edges = graph.edges.filter(
    (edge) =>
      cleanEntityID(edge.source) !== cleanEntityID(id) &&
      cleanEntityID(edge.target) !== cleanEntityID(id),
  );

  return { nodes, edges };
};

export const removeSubGraph = (
  graph: Graph,
  id: string,
  subordinate: boolean = true,
): Graph => {
  const nodes = graph.nodes.filter((node) => !sameEntity(node.id, id));
  const edges = graph.edges.filter(
    (edge) => !sameEntity(edge.source, id) && !sameEntity(edge.target, id),
  );

  const filteredGraph = graph.edges
    .filter((edge) => sameEntity(subordinate ? edge.source : edge.target, id))
    .map((edge) => edge.target)
    .reduce((acc, target) => removeSubGraph(acc, target, subordinate), {
      nodes,
      edges,
    });

  return filteredGraph;
};

export const isEdge = (elm: object) =>
  Object.hasOwnProperty.call(elm, "source") &&
  Object.hasOwnProperty.call(elm, "target");

export const isNode = (elm: object) => !isEdge(elm);

export const isDiscovered = (graph: Graph, dep: string) =>
  graph.nodes.some((node) => cleanEntityID(node.id) === cleanEntityID(dep));

export const removeEntities = (graph: Graph, entityIDs: string | string[]) => {
  return Array.isArray(entityIDs)
    ? entityIDs.reduce((acc, id) => removeNode(acc, id), graph)
    : removeNode(graph, entityIDs);
};

/**
 * The given entities plus every subordinate reached by following edges from
 * parent to child. A cycle stops the walk. Roots missing from the graph are
 * kept so a selection can still be cleared.
 */
export const subordinateClosure = (
  graph: Graph,
  roots: readonly string[],
): string[] => {
  const children = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const source = cleanEntityID(edge.source);
    const target = cleanEntityID(edge.target);
    const list = children.get(source);
    if (list) list.push(target);
    else children.set(source, [target]);
  }
  const present = new Map(
    graph.nodes.map((node) => [cleanEntityID(node.id), node.id]),
  );
  const rootKeys = new Set(
    roots.map((id) => cleanEntityID(id)).filter((id) => id),
  );
  const seen = new Set<string>();
  const ordered: string[] = [];
  const stack = [...rootKeys];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const stored = present.get(id);
    if (!stored) {
      if (rootKeys.has(id)) ordered.push(id);
      continue;
    }
    ordered.push(stored);
    const pending = children.get(id)?.slice();
    while (pending && pending.length > 0) {
      const child = pending.pop();
      if (child) stack.push(child);
    }
  }
  return ordered;
};

export const areDisconnected = (graph: Graph, nodeA: string, nodeB: string) => {
  return !graph.edges.some(
    (edge) =>
      (cleanEntityID(edge.source) === cleanEntityID(nodeA) &&
        cleanEntityID(edge.target) === cleanEntityID(nodeB)) ||
      (cleanEntityID(edge.target) === cleanEntityID(nodeA) &&
        cleanEntityID(edge.source) === cleanEntityID(nodeB)),
  );
};
