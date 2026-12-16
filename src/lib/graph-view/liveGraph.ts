import { Graph, GraphEdge, GraphNode } from "../graph-data/types";
import {
  DiscoveryOrigin,
  edgeBetween,
  edgePairKey,
  linkDiscovery,
  statementFill,
} from "../graph-data/utils";
import { SubordianteStatement } from "../openid-federation/types";
import { cleanEntityID, sameEntity } from "../utils";
import { nodeEntityType, nodeIcon } from "./project";
import { SessionIndexEdge, SessionIndexNode } from "./types";

/** How long discovery waits before one React update and one IndexedDB write. */
export const PUBLISH_MS = 100;

export interface TopologyWrite {
  clear: boolean;
  nodes: SessionIndexNode[];
  edges: SessionIndexEdge[];
  dropNodes: string[];
  dropEdges: string[];
  payloads: Graph;
}

const topologyNode = (node: GraphNode): SessionIndexNode => ({
  id: node.id,
  label: node.label,
  fill: node.fill,
  entityType: nodeEntityType(node),
  icon: nodeIcon(node),
});

const topologyEdge = (edge: GraphEdge): SessionIndexEdge => ({
  id: edge.id,
  source: edge.source,
  target: edge.target,
  label: edge.label,
  fill: edge.fill,
});

const slimNode = (node: GraphNode): GraphNode =>
  ({
    id: node.id,
    label: node.label,
    fill: node.fill,
    entityType: nodeEntityType(node),
    icon: nodeIcon(node),
  }) as GraphNode;

/**
 * The working federation graph. Topology grows by appending; payloads are
 * queued for IndexedDB and dropped from the objects the canvas keeps.
 */
export class LiveGraph {
  graph: Graph = { nodes: [], edges: [] };
  private nodeIndex = new Map<string, GraphNode>();
  private edgePairs = new Set<string>();
  private edgeById = new Map<string, GraphEdge>();
  private storedNodes = new Set<string>();
  private storedEdges = new Set<string>();
  private storedPayloads = new Set<string>();
  private storedStatements = new Set<string>();
  private pendingNodes: SessionIndexNode[] = [];
  private pendingEdges: SessionIndexEdge[] = [];
  private dropNodes: string[] = [];
  private dropEdges: string[] = [];
  private payloads: Graph = { nodes: [], edges: [] };
  private clearFirst = false;
  private queued = new Set<string>();

  hasNode(id: string): boolean {
    return this.nodeIndex.has(cleanEntityID(id));
  }

  node(id: string): GraphNode | undefined {
    return this.nodeIndex.get(cleanEntityID(id));
  }

  edge(id: string): GraphEdge | undefined {
    return this.edgeById.get(id);
  }

  links(left: string, right: string): boolean {
    return (
      this.edgePairs.has(edgePairKey(left, right)) ||
      this.edgePairs.has(edgePairKey(right, left))
    );
  }

  isQueued(id: string): boolean {
    return this.queued.has(cleanEntityID(id));
  }

  /**
   * Ids not already discovered or queued. A refresh admits entities that are
   * already in the graph so they can be fetched again. Records the new ones
   * as queued.
   */
  admit(ids: readonly string[], options?: { refresh?: boolean }): string[] {
    const fresh: string[] = [];
    for (const id of ids) {
      if (!id) continue;
      const key = cleanEntityID(id);
      if (this.queued.has(key)) continue;
      if (this.nodeIndex.has(key) && !options?.refresh) continue;
      this.queued.add(key);
      fresh.push(id);
    }
    return fresh;
  }

  forgetQueued(id: string) {
    this.queued.delete(cleanEntityID(id));
  }

  link(
    discovered: Graph,
    discovery: string,
    origin: DiscoveryOrigin | undefined,
  ) {
    const fromNodes = this.graph.nodes.length;
    const fromEdges = this.graph.edges.length;
    linkDiscovery(
      this.graph,
      discovered,
      discovery,
      origin,
      this.nodeIndex,
      this.edgePairs,
    );
    this.noteGrown(fromNodes, fromEdges);
  }

  /** Replace the payload and the drawn fields of an entity already in the graph. */
  refreshNode(incoming: GraphNode): boolean {
    const key = cleanEntityID(incoming.id);
    const current = this.nodeIndex.get(key);
    if (!current) return false;
    const slim = this.forcePayload(incoming);
    current.label = slim.label || incoming.label;
    current.fill = slim.fill || incoming.fill;
    current.entityType = nodeEntityType(slim) || nodeEntityType(incoming);
    current.icon = nodeIcon(incoming);
    this.pendingNodes = this.pendingNodes.filter(
      (node) => cleanEntityID(node.id) !== key,
    );
    this.pendingNodes.push(topologyNode(current));
    return true;
  }

  /** Store a new subordinate statement and repaint the edge. */
  refreshStatement(edgeId: string, statement: SubordianteStatement): boolean {
    const edge = this.edgeById.get(edgeId);
    if (!edge) return false;
    edge.fill = statementFill(statement);
    this.storedStatements.add(edgeId);
    this.payloads.edges = this.payloads.edges.filter(
      (item) => item.id !== edgeId,
    );
    this.payloads.edges.push({ ...edge, subStatement: statement });
    this.pendingEdges = this.pendingEdges.filter((item) => item.id !== edgeId);
    this.pendingEdges.push(topologyEdge(edge));
    return true;
  }

  /** Link two entities that are already in the graph. */
  linkChild(parentId: string, childId: string): GraphEdge | undefined {
    if (!parentId || !childId || sameEntity(parentId, childId))
      return undefined;
    if (this.edgePairs.has(edgePairKey(parentId, childId))) return undefined;
    const parent = this.node(parentId);
    const child = this.node(childId);
    if (!parent || !child) return undefined;
    const edge = edgeBetween(parent, child);
    this.graph.edges.push(edge);
    this.edgeById.set(edge.id, edge);
    this.edgePairs.add(edgePairKey(edge.source, edge.target));
    if (!this.storedEdges.has(edge.id)) {
      this.storedEdges.add(edge.id);
      this.pendingEdges.push(topologyEdge(edge));
    }
    if (edge.subStatement) {
      this.storedStatements.add(edge.id);
      this.payloads.edges = this.payloads.edges.filter(
        (item) => item.id !== edge.id,
      );
      this.payloads.edges.push(edge);
    }
    return edge;
  }

  /** Drop entities and edges from the working graph and from the next write. */
  removeMembers(nodeIds: readonly string[], edgeIds: readonly string[]) {
    const dropNodes = new Set(nodeIds.map((id) => cleanEntityID(id)));
    const dropEdgeIds = new Set(edgeIds);
    if (dropNodes.size === 0 && dropEdgeIds.size === 0) return;

    for (const edge of this.graph.edges) {
      if (
        dropNodes.has(cleanEntityID(edge.source)) ||
        dropNodes.has(cleanEntityID(edge.target))
      )
        dropEdgeIds.add(edge.id);
    }

    const nodes = this.graph.nodes.filter(
      (node) => !dropNodes.has(cleanEntityID(node.id)),
    );
    const edges = this.graph.edges.filter((edge) => !dropEdgeIds.has(edge.id));
    this.pendingNodes = this.pendingNodes.filter(
      (node) => !dropNodes.has(cleanEntityID(node.id)),
    );
    this.pendingEdges = this.pendingEdges.filter(
      (edge) =>
        !dropEdgeIds.has(edge.id) &&
        !dropNodes.has(cleanEntityID(edge.source)) &&
        !dropNodes.has(cleanEntityID(edge.target)),
    );
    this.payloads = {
      nodes: this.payloads.nodes.filter(
        (node) => !dropNodes.has(cleanEntityID(node.id)),
      ),
      edges: this.payloads.edges.filter((edge) => !dropEdgeIds.has(edge.id)),
    };

    for (const key of dropNodes) {
      this.queued.delete(key);
      if (!this.storedNodes.has(key)) continue;
      this.storedNodes.delete(key);
      this.storedPayloads.delete(key);
      this.dropNodes.push(key);
    }
    for (const id of dropEdgeIds) {
      if (!this.storedEdges.has(id)) continue;
      this.storedEdges.delete(id);
      this.storedStatements.delete(id);
      this.dropEdges.push(id);
    }
    this.install(nodes, edges);
  }

  /** Keep this graph. Write only nodes and edges that are not stored yet. */
  diff(next: Graph) {
    const nodes = next.nodes.map((node) => this.detachNode(node));
    const edges = next.edges.map((edge) => this.detachEdge(edge));
    const nextNodes = new Set(nodes.map((node) => cleanEntityID(node.id)));
    const nextEdges = new Set(edges.map((edge) => edge.id));
    for (const key of [...this.storedNodes]) {
      if (nextNodes.has(key)) continue;
      this.storedNodes.delete(key);
      this.storedPayloads.delete(key);
      this.dropNodes.push(key);
    }
    for (const id of [...this.storedEdges]) {
      if (nextEdges.has(id)) continue;
      this.storedEdges.delete(id);
      this.storedStatements.delete(id);
      this.dropEdges.push(id);
    }
    this.queueNew(nodes, edges);
    this.install(nodes, edges);
  }

  /** Drop the stored topology, then write this graph in its place. */
  replace(next: Graph) {
    this.pendingNodes = [];
    this.pendingEdges = [];
    this.dropNodes = [];
    this.dropEdges = [];
    this.storedNodes.clear();
    this.storedEdges.clear();
    this.storedPayloads.clear();
    this.storedStatements.clear();
    this.clearFirst = true;
    const nodes = next.nodes.map((node) => this.detachNode(node));
    const edges = next.edges.map((edge) => this.detachEdge(edge));
    this.queueNew(nodes, edges);
    this.install(nodes, edges);
  }

  /** A graph already stored. Nothing is written until it changes. */
  adopt(next: Graph) {
    this.pendingNodes = [];
    this.pendingEdges = [];
    this.dropNodes = [];
    this.dropEdges = [];
    this.clearFirst = false;
    this.storedPayloads.clear();
    this.storedStatements.clear();
    this.install(next.nodes, next.edges);
    this.storedNodes = new Set(this.nodeIndex.keys());
    this.storedEdges = new Set(next.edges.map((edge) => edge.id));
  }

  paintEdge(id: string, fill: string): boolean {
    const edge = this.edgeById.get(id);
    if (!edge || edge.fill === fill) return false;
    edge.fill = fill;
    this.pendingEdges.push(topologyEdge(edge));
    return true;
  }

  take(): TopologyWrite | undefined {
    const pending =
      this.clearFirst ||
      this.pendingNodes.length > 0 ||
      this.pendingEdges.length > 0 ||
      this.dropNodes.length > 0 ||
      this.dropEdges.length > 0 ||
      this.payloads.nodes.length > 0 ||
      this.payloads.edges.length > 0;
    if (!pending) return undefined;
    const write: TopologyWrite = {
      clear: this.clearFirst,
      nodes: this.pendingNodes,
      edges: this.pendingEdges,
      dropNodes: this.dropNodes,
      dropEdges: this.dropEdges,
      payloads: this.payloads,
    };
    this.clearFirst = false;
    this.pendingNodes = [];
    this.pendingEdges = [];
    this.dropNodes = [];
    this.dropEdges = [];
    this.payloads = { nodes: [], edges: [] };
    return write;
  }

  reset() {
    this.graph = { nodes: [], edges: [] };
    this.nodeIndex.clear();
    this.edgePairs.clear();
    this.edgeById.clear();
    this.storedNodes.clear();
    this.storedEdges.clear();
    this.storedPayloads.clear();
    this.storedStatements.clear();
    this.pendingNodes = [];
    this.pendingEdges = [];
    this.dropNodes = [];
    this.dropEdges = [];
    this.payloads = { nodes: [], edges: [] };
    this.clearFirst = false;
    this.queued.clear();
  }

  private queueNew(nodes: GraphNode[], edges: GraphEdge[]) {
    for (const node of nodes) {
      const key = cleanEntityID(node.id);
      if (this.storedNodes.has(key)) continue;
      this.storedNodes.add(key);
      this.pendingNodes.push(topologyNode(node));
    }
    for (const edge of edges) {
      if (this.storedEdges.has(edge.id)) continue;
      this.storedEdges.add(edge.id);
      this.pendingEdges.push(topologyEdge(edge));
    }
  }

  private noteGrown(fromNodes: number, fromEdges: number) {
    const slimNodes = this.graph.nodes.slice(fromNodes).map((node) => {
      const slim = this.detachNode(node);
      const key = cleanEntityID(slim.id);
      this.nodeIndex.set(key, slim);
      this.queued.delete(key);
      if (!this.storedNodes.has(key)) {
        this.storedNodes.add(key);
        this.pendingNodes.push(topologyNode(slim));
      }
      return slim;
    });
    const slimEdges = this.graph.edges.slice(fromEdges).map((edge) => {
      const next = this.detachEdge(edge);
      this.edgeById.set(next.id, next);
      this.edgePairs.add(edgePairKey(next.source, next.target));
      if (!this.storedEdges.has(next.id)) {
        this.storedEdges.add(next.id);
        this.pendingEdges.push(topologyEdge(next));
      }
      return next;
    });
    this.graph = {
      nodes: this.graph.nodes.slice(0, fromNodes).concat(slimNodes),
      edges: this.graph.edges.slice(0, fromEdges).concat(slimEdges),
    };
  }

  private forcePayload(node: GraphNode): GraphNode {
    const key = cleanEntityID(node.id);
    if (node.info?.ec) {
      this.storedPayloads.add(key);
      this.payloads.nodes = this.payloads.nodes.filter(
        (item) => cleanEntityID(item.id) !== key,
      );
      this.payloads.nodes.push(node);
    }
    return slimNode(node);
  }

  private detachNode(node: GraphNode): GraphNode {
    if (!node.info?.ec) return node;
    const key = cleanEntityID(node.id);
    if (!this.storedPayloads.has(key)) {
      this.storedPayloads.add(key);
      this.payloads.nodes.push(node);
    }
    return slimNode(node);
  }

  private detachEdge(edge: GraphEdge): GraphEdge {
    if (!edge.subStatement) return edge;
    if (!this.storedStatements.has(edge.id)) {
      this.storedStatements.add(edge.id);
      this.payloads.edges.push(edge);
    }
    const { subStatement, ...rest } = edge;
    return { ...rest, fill: statementFill(subStatement) } as GraphEdge;
  }

  private install(nodes: GraphNode[], edges: GraphEdge[]) {
    this.graph = { nodes, edges };
    this.nodeIndex = new Map(
      nodes.map((node) => [cleanEntityID(node.id), node]),
    );
    this.edgePairs = new Set(
      edges.map((edge) => edgePairKey(edge.source, edge.target)),
    );
    this.edgeById = new Map(edges.map((edge) => [edge.id, edge]));
  }
}
