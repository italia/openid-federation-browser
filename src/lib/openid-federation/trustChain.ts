import * as jose from "jose";
import axios from "axios";
import { jsonToPublicKey } from "./utils";
import {
  validateSubordinateStatement,
  validateEntityConfiguration,
  verifyTrustMark,
} from "./validation";
import {
  EntityConfiguration,
  NodeInfo,
  JWTHeader,
  EntityConfigurationPayload,
  SubordianteStatement,
  EntityType,
  SubordinateStatementPayload,
  TrustMark,
} from "./types";
import { cleanEntityID, sameEntity } from "../utils";
import { entityStore } from "../entity-store";
import { Graph, GraphEdge, GraphNode } from "../graph-data/types";
import { genEdge, updateGraph } from "../graph-data/utils";
import { setEntityType } from "./utils";
import { checkViewValidity } from "./utils";
import {
  createSerialQueue,
  withDiscoveryRequest,
  withDiscoveryTask,
} from "./requestPool";
import Ajv from "ajv";
import schema from "../graph-data/graph.schema.json";

const schemaValidator = new Ajv().compile(schema);

const cors_proxy = import.meta.env.VITE_CORS_PROXY || "";

/** A hung fetch keeps its pool slot only until this deadline. */
export const DISCOVERY_REQUEST_TIMEOUT_MS = 20_000;

export class DiscoveryTimeoutError extends Error {
  constructor() {
    super("Discovery request timed out");
    this.name = "DiscoveryTimeoutError";
  }
}

export const isAbortError = (thrown: unknown): boolean => {
  if (!thrown || typeof thrown !== "object") return false;
  const error = thrown as { name?: string; code?: string };
  return (
    error.name === "AbortError" ||
    error.name === "CanceledError" ||
    error.code === "ERR_CANCELED"
  );
};

// The deadline aborts only this request. It is not a user stop: Stop still
// arrives on the parent signal, and a timeout stays a normal failure so the
// queue can release the slot and continue.
const discoveryGet = (url: string, signal?: AbortSignal) =>
  withDiscoveryRequest(async () => {
    if (signal?.aborted) {
      throw new DOMException("The operation was aborted.", "AbortError");
    }

    const timeout = new AbortController();
    const timer = setTimeout(
      () => timeout.abort(),
      DISCOVERY_REQUEST_TIMEOUT_MS,
    );
    const onAbort = () => timeout.abort();
    signal?.addEventListener("abort", onAbort);

    try {
      return await axios.get(cors_proxy + url, { signal: timeout.signal });
    } catch (error) {
      if (signal?.aborted) throw error;
      if (timeout.signal.aborted) throw new DiscoveryTimeoutError();
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  });

const getSubordinateStatement = async (
  fetchEndpoint: string,
  sub: string,
  ec: EntityConfiguration,
  signal?: AbortSignal,
): Promise<SubordianteStatement> => {
  const completeFetchEndpoint = `${fetchEndpoint}?sub=${sub}`;
  const response = await discoveryGet(completeFetchEndpoint, signal);
  const payload = jose.decodeJwt(response.data) as SubordinateStatementPayload;
  const header = jose.decodeProtectedHeader(response.data) as JWTHeader;

  const jwks = payload.jwks.keys as unknown as {
    [key: string]: string | string[];
  }[];

  payload.jwks.keys = jwks.map((jwk) => jsonToPublicKey(jwk));

  const subordinate: SubordianteStatement = {
    jwt: response.data,
    header,
    payload,
    valid: false,
  };
  await validateSubordinateStatement(subordinate, ec, sub);

  return subordinate;
};

const getEntityConfigurations = async (
  subject: string,
  wellKnownEndpoint: string = ".well-known/openid-federation",
  signal?: AbortSignal,
): Promise<EntityConfiguration> => {
  const subjectWellKnown = subject.endsWith("/") ? subject : subject + "/";

  const { data: jwt } = await discoveryGet(
    subjectWellKnown + wellKnownEndpoint,
    signal,
  );

  const header = jose.decodeProtectedHeader(jwt) as JWTHeader;
  const payload = jose.decodeJwt(jwt) as EntityConfigurationPayload;

  const jwks = payload.jwks.keys as unknown as {
    [key: string]: string | string[];
  }[];

  payload.jwks.keys = jwks.map((jwk) => jsonToPublicKey(jwk));

  const ec: EntityConfiguration = {
    entity: subject,
    jwt,
    header,
    payload,
    valid: false,
    subordinates: {},
  };
  await validateEntityConfiguration(ec);

  return ec;
};

const attachedInfo = async (node: GraphNode): Promise<NodeInfo | undefined> => {
  if (node.info?.ec) return node.info;
  const stored = await entityStore.get(node.id);
  if (!stored?.ec) return undefined;
  node.info = stored;
  return stored;
};

export const discoverNode = async (
  currenECUrl: string,
  graph: Graph = { nodes: [], edges: [] },
  signal?: AbortSignal,
): Promise<Graph> => {
  const currentNodeEC = await getEntityConfigurations(
    currenECUrl,
    ".well-known/openid-federation",
    signal,
  );
  const federationListEndpoint =
    currentNodeEC.payload.metadata?.federation_entity?.federation_list_endpoint;

  const currentNode: NodeInfo = {
    ec: currentNodeEC,
    immDependants: [],
    type: EntityType.Leaf,
  };

  if (federationListEndpoint) {
    const response = await discoveryGet(federationListEndpoint, signal);
    if (!Array.isArray(response.data))
      throw new Error("Invalid subordinate list response");
    currentNode.immDependants = response.data;
  }

  if (currentNodeEC.payload.trust_marks) {
    currentNode.trustMarks = await verifyDiscoveredTrustMarks(
      currentNodeEC,
      graph,
      signal,
    );
  }

  setEntityType(currentNode);

  const authority_hints = currentNode.ec.payload.authority_hints;

  if (authority_hints) {
    const existentParents = graph.nodes.filter((node) =>
      authority_hints.some((ah) => sameEntity(ah, node.id)),
    );

    await Promise.all(
      existentParents.map(async (parent) => {
        const info = await attachedInfo(parent);
        const federationFetchEndpoint =
          info?.ec.payload?.metadata?.federation_entity
            ?.federation_fetch_endpoint;

        if (info && federationFetchEndpoint) {
          try {
            const subordinateStatements = await getSubordinateStatement(
              federationFetchEndpoint,
              currenECUrl,
              info.ec,
              signal,
            );

            currentNode.ec.subordinates[info.ec.entity] = subordinateStatements;
          } catch (e) {
            if (isAbortError(e)) throw e;
            console.error(e);
          }
        }
      }),
    );
  }

  if (currentNode.immDependants.length > 0) {
    const existentChildren = graph.nodes.filter((node) =>
      currentNode.immDependants.some((dep) => sameEntity(dep, node.id)),
    );

    const federationFetchEndpoint =
      currentNode.ec.payload?.metadata?.federation_entity
        ?.federation_fetch_endpoint;

    await Promise.all(
      existentChildren.map(async (child) => {
        if (!federationFetchEndpoint) return;
        const info = await attachedInfo(child);
        if (!info?.ec) return;
        try {
          const subordinateStatements = await getSubordinateStatement(
            federationFetchEndpoint,
            child.id,
            currentNode.ec,
            signal,
          );

          info.ec.subordinates[currentNode.ec.entity] = subordinateStatements;
        } catch (e) {
          if (isAbortError(e)) throw e;
          console.error(e);
        }
      }),
    );
  }

  return updateGraph(currentNode, graph);
};

const mergeDiscovered = (current: Graph, discovered: Graph): Graph => {
  let nodes = current.nodes;
  for (const node of discovered.nodes) {
    if (!nodes.some((existing) => existing.id === node.id)) {
      nodes = [...nodes, node];
    }
  }
  return { nodes, edges: current.edges };
};

export const discoverNodes = async (
  entities: string[],
  graph: Graph = { nodes: [], edges: [] },
): Promise<{ graph: Graph; failed: { entity: string; error: Error }[] }> => {
  const failed: { entity: string; error: Error }[] = [];
  let current = graph;
  const merge = createSerialQueue();

  await Promise.all(
    entities.map((entity) =>
      withDiscoveryTask(async () => {
        const base = current;
        try {
          const discovered = await discoverNode(entity, base);
          await merge(() => {
            current = mergeDiscovered(current, discovered);
          });
        } catch (e) {
          console.error(e);
          failed.push({ entity, error: e as Error });
        }
      }),
    ),
  );

  return { graph: current, failed };
};

export const traverseUp = async (
  currenECUrl: string,
  child: NodeInfo | undefined = undefined,
  graph: Graph = { nodes: [], edges: [] },
): Promise<Graph> => {
  const newGraph = await discoverNode(currenECUrl, graph);
  const discoveredNode = newGraph.nodes.find((node) =>
    sameEntity(node.id, currenECUrl),
  );

  if (!discoveredNode) return newGraph;

  if (child) newGraph.edges.push(genEdge(discoveredNode.info, child));

  const authorityHints = discoveredNode.info.ec.payload?.authority_hints;

  if (authorityHints && authorityHints.length > 0)
    return traverseUp(authorityHints[0], discoveredNode.info, newGraph);

  return newGraph;
};

type TrustMarkIdSource = {
  id?: unknown;
  trust_mark_type?: unknown;
  trust_mark_id?: unknown;
  [key: string]: unknown;
};

const nonEmptyString = (value: unknown) =>
  typeof value === "string" && value.length > 0 ? value : undefined;

export const trustMarkIdentifier = (
  ...sources: Array<TrustMarkIdSource | undefined>
): string => {
  for (const source of sources) {
    if (!source) continue;
    const value =
      nonEmptyString(source.id) ??
      nonEmptyString(source.trust_mark_type) ??
      nonEmptyString(source.trust_mark_id);
    if (value) return value;
  }
  return "";
};

const decodeTrustMark = (tm: Record<string, string>): TrustMark => {
  const payload = jose.decodeJwt(tm.trust_mark);
  return {
    id: trustMarkIdentifier(tm, payload),
    header: jose.decodeProtectedHeader(tm.trust_mark) as JWTHeader,
    payload,
    jwt: tm.trust_mark,
    valid: false,
  };
};

const issuerKeysFromGraph = async (iss: string, graph: Graph) => {
  const holder = graph.nodes.find(
    (node) =>
      sameEntity(node.id, iss) ||
      Boolean(
        node.info?.ec &&
          (sameEntity(node.info.ec.entity, iss) ||
            sameEntity(node.info.ec.payload?.iss || "", iss)),
      ),
  );
  const info = holder ? await attachedInfo(holder) : await entityStore.get(iss);
  if (!info?.ec.valid) return [];
  return info.ec.payload.jwks?.keys ?? [];
};

const verifyDiscoveredTrustMarks = async (
  ec: EntityConfiguration,
  graph: Graph,
  signal?: AbortSignal,
): Promise<TrustMark[]> => {
  const marks = ec.payload.trust_marks || [];
  const verified: TrustMark[] = [];

  for (const raw of marks) {
    const tm = decodeTrustMark(raw);
    const iss = String(tm.payload.iss || "");
    let keys = await issuerKeysFromGraph(iss, graph);

    if (keys.length === 0 && sameEntity(iss, ec.entity) && ec.valid) {
      keys = ec.payload.jwks?.keys ?? [];
    }

    if (keys.length === 0 && iss) {
      try {
        const issuer = await getEntityConfigurations(
          iss,
          ".well-known/openid-federation",
          signal,
        );
        if (issuer.valid) keys = issuer.payload.jwks?.keys ?? [];
      } catch (error) {
        if (isAbortError(error)) throw error;
        console.error(error);
      }
    }

    await verifyTrustMark(tm, keys, ec.entity);
    verified.push(tm);
  }

  return verified;
};

const reverifyStaticGraph = async (graph: Graph): Promise<Graph> => {
  for (const node of graph.nodes) {
    node.info.ec.valid = false;
    node.info.ec.invalidReason = undefined;
    await validateEntityConfiguration(node.info.ec);
  }

  for (const node of graph.nodes) {
    for (const tm of node.info.trustMarks || []) {
      tm.valid = false;
      tm.invalidReason = undefined;
      await verifyTrustMark(
        tm,
        await issuerKeysFromGraph(String(tm.payload?.iss || ""), graph),
        node.info.ec.entity,
      );
    }

    for (const statement of Object.values(node.info.ec.subordinates || {})) {
      const superior = graph.nodes.find(
        (candidate) =>
          candidate.info.ec.valid &&
          sameEntity(
            candidate.info.ec.payload?.iss || candidate.id,
            statement.payload?.iss || "",
          ),
      );
      if (!superior) {
        statement.valid = false;
        statement.invalidReason = "No key found";
        continue;
      }
      await validateSubordinateStatement(
        statement,
        superior.info.ec,
        statement.payload?.sub,
      );
    }
  }

  for (const edge of graph.edges) {
    if (!edge.subStatement) continue;
    const superior = graph.nodes.find(
      (node) => node.info.ec.valid && sameEntity(node.id, edge.source),
    );
    if (!superior) {
      edge.subStatement.valid = false;
      edge.subStatement.invalidReason = "No key found";
      continue;
    }
    await validateSubordinateStatement(
      edge.subStatement,
      superior.info.ec,
      edge.target,
    );
  }

  return graph;
};

export const evaluateTrustChain = (
  { nodes, edges }: Graph,
  selected: string[],
): string | undefined => {
  const selectedNodes = nodes.filter((node) =>
    selected.some((id) => sameEntity(id, node.id)),
  );
  const leafNodes = selectedNodes.filter((node) => node.info.type === "Leaf");
  const anchorNodes = selectedNodes.filter(
    (node) => node.info.type === "Trust Anchor",
  );

  if (leafNodes.length !== 1 || anchorNodes.length !== 1) return undefined;

  const leaf = leafNodes[0];
  const anchor = anchorNodes[0];
  const selectedEdges = edges.filter(
    (edge) =>
      selectedNodes.some((node) => sameEntity(node.id, edge.source)) &&
      selectedNodes.some((node) => sameEntity(node.id, edge.target)),
  );

  if (selectedEdges.length !== selectedNodes.length - 1) return undefined;

  const subordinateJwts: string[] = [];
  const visited = new Set<string>([cleanEntityID(leaf.id)]);
  let current = leaf.id;

  while (!sameEntity(current, anchor.id)) {
    const edge = selectedEdges.find((candidate) =>
      sameEntity(candidate.target, current),
    );
    const jwt = edge?.subStatement?.jwt;
    if (!edge || !jwt) return undefined;
    if (visited.has(cleanEntityID(edge.source))) return undefined;
    subordinateJwts.push(jwt);
    visited.add(cleanEntityID(edge.source));
    current = edge.source;
  }

  if (visited.size !== selectedNodes.length) return undefined;
  if (!leaf.info.ec.jwt || !anchor.info.ec.jwt) return undefined;

  return JSON.stringify([
    leaf.info.ec.jwt,
    ...subordinateJwts,
    anchor.info.ec.jwt,
  ]);
};

export const exportView = (
  graph: Graph,
  staticExport: boolean = false,
): string => {
  if (staticExport) return JSON.stringify(graph, null, 2);

  return JSON.stringify(
    {
      nodes: graph.nodes.map((node) => node.id),
      edges: graph.edges.map((edge) => ({
        source: edge.source,
        target: edge.target,
      })),
    },
    null,
    2,
  );
};

export const importView = async (
  view: string,
): Promise<{ graph: Graph; errors: [string, Error][] }> => {
  let parsed;

  try {
    parsed = JSON.parse(view);
  } catch {
    throw new Error("Not a valid JSON");
  }

  if (parsed.nodes.length === 0) throw new Error("Empty view data");

  if (typeof parsed.nodes[0] === "object") {
    const staticSchemaCheck = schemaValidator(parsed);
    if (!staticSchemaCheck) {
      throw new Error("Invalid view data");
    }
    return { graph: await reverifyStaticGraph(parsed as Graph), errors: [] };
  }

  parsed = parsed as {
    nodes: string[];
    edges: { source: string; target: string }[];
  };

  if (!checkViewValidity(parsed)) throw new Error("Invalid view data");

  const errorNodes: [string, Error][] = [];
  const newNodes: GraphNode[] = [];

  await Promise.all(
    parsed.nodes.map(async (entity) => {
      try {
        newNodes.push((await discoverNode(entity)).nodes[0]);
      } catch (e) {
        errorNodes.push([entity, e as Error]);
      }
    }),
  );

  const newEdges: GraphEdge[] = (
    await Promise.all(
      parsed.edges.map(async (edge) => {
        const parent = newNodes.find((node) =>
          sameEntity(node.id, edge.source),
        );
        const currentNode = newNodes.find((node) =>
          sameEntity(node.id, edge.target),
        );

        if (!parent || !currentNode) return undefined;

        const label = `${edge.source}-${edge.target}`;
        const federationFetchEndpoint =
          parent.info.ec.payload?.metadata?.federation_entity
            ?.federation_fetch_endpoint;

        if (federationFetchEndpoint) {
          try {
            const subordinateStatements = await getSubordinateStatement(
              federationFetchEndpoint,
              edge.target,
              parent.info.ec,
            );

            currentNode.info.ec.subordinates[parent.info.ec.entity] =
              subordinateStatements;
          } catch (e) {
            console.error(e);
          }
        }

        return {
          id: label,
          label,
          subStatement: currentNode.info.ec.subordinates[parent.info.ec.entity],
          source: edge.source,
          target: edge.target,
        };
      }),
    )
  ).filter((edge) => edge !== undefined) as GraphEdge[];

  return {
    graph: {
      nodes: newNodes,
      edges: newEdges,
    },
    errors: errorNodes,
  };
};
