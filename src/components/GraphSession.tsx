import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useIntl } from "react-intl";
import { GraphCanvasRef, InternalGraphEdge, InternalGraphNode } from "reagraph";
import {
  discoverNode,
  discoverNodes,
  evaluateTrustChain,
  exportView,
  importView,
  traverseUp,
} from "../lib/openid-federation/trustChain";
import { Graph, GraphEdge, GraphNode } from "../lib/graph-data/types";
import {
  areDisconnected,
  genEdge,
  removeEntities as _removeEntities,
} from "../lib/graph-data/utils";
import {
  cleanEntityID,
  downloadJsonFile,
  isModalShowed,
  isValidUrl,
  persistSession,
  sameEntity,
  showModal,
} from "../lib/utils";
import { loggedFromThrown, ModalErrorHandler } from "../lib/errors";
import { useErrorLog } from "../lib/errorLog";
import {
  claimPendingAddition,
  CURRENT_SESSION_KEY,
  DiscoveryTarget,
  PENDING_ADDITION_KEY,
  readDiscoveryTarget,
  TRUST_ANCHOR_URL_KEY,
} from "../lib/discoveryRequest";

export interface GraphSessionValue {
  canvasRef: React.RefObject<GraphCanvasRef | null>;
  nodes: GraphNode[];
  edges: GraphEdge[];
  selections: string[];
  actives: string[];
  highlighting: boolean;
  tc: string | undefined;
  notification: string;
  sidebarVisible: boolean;
  currentContextMenu: InternalGraphNode | InternalGraphEdge | undefined;
  errorModalText: Error;
  errorDetails: string[] | undefined;
  setSelections: React.Dispatch<React.SetStateAction<string[]>>;
  setActives: React.Dispatch<React.SetStateAction<string[]>>;
  closeSidebar: () => void;
  onSessionSave: () => void;
  onEntityAdd: () => void;
  onExport: () => void;
  onTCCopy: () => void;
  onNodesRemove: (entities: string[]) => void;
  onModalError: ModalErrorHandler;
  onEdgeAdd: (nodeA: string, nodeB: string) => void;
  onEdgeRemove: (id: string) => void;
  onNodesAdd: (nodes: string[]) => void;
  onSelection: (node: string) => void;
  isFailed: (node: string) => boolean;
  isDiscovered: (node: string) => boolean;
  isDisconnected: (nodeA: string, nodeB: string) => boolean;
  isInDiscoveryQueue: (node: string) => boolean;
  acceptDiscoverList: () => void;
  dismissDiscoverList: () => void;
  exportGraph: (staticExport: boolean) => void;
  saveNamedSession: (name: string) => void;
  addEntity: (entityID: string) => void;
  isValidUrl: (value: string) => boolean;
  openNodeMenu: (nodeId: string) => void;
  openEdgeMenu: (edgeId: string) => void;
  toggleNodeSelection: (nodeId: string) => void;
  clearSelection: () => void;
  onClearViewport: () => void;
  clearViewport: () => void;
}

const discoverInto = (target: DiscoveryTarget, graph: Graph) =>
  target.searchType === "entity"
    ? traverseUp(target.url, undefined, graph)
    : discoverNode(target.url, graph);

const GraphSessionContext = createContext<GraphSessionValue | undefined>(
  undefined,
);

export const useGraphSession = () => {
  const value = useContext(GraphSessionContext);
  if (!value)
    throw new Error("useGraphSession must be used within GraphSessionProvider");
  return value;
};

export const GraphSessionProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const intl = useIntl();
  const canvasRef = useRef<GraphCanvasRef | null>(null);
  const [reloadId, setReloadId] = useState(0);
  const graphRef = useRef<Graph>({ nodes: [], edges: [] });
  const readyRef = useRef(false);
  const chainRef = useRef<Promise<void>>(Promise.resolve());
  const fitTimer = useRef<number | undefined>(undefined);
  const updateGraphRef = useRef<(graph: Graph) => void>(() => undefined);
  const reportRef = useRef<(url: string, error: unknown) => void>(
    () => undefined,
  );
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<GraphEdge[]>([]);
  const [actives, setActives] = useState<string[]>([]);
  const [selections, setSelections] = useState<string[]>([]);
  const [highlighting, setHighlighting] = useState<boolean>(false);
  const [tc, setTc] = useState<string | undefined>(undefined);
  const [notification, setNotification] = useState<string>("");
  const [failedNodes, setFailedNodes] = useState<string[]>([]);
  const [currentContextMenu, setCurrentContextMenu] = useState<
    InternalGraphNode | InternalGraphEdge | undefined
  >(undefined);
  const [errorModalText, setErrorModalText] = useState(new Error());
  const [errorDetails, setErrorDetails] = useState<string[] | undefined>(
    undefined,
  );
  const [discoverQueue, setDiscoveryQueue] = useState<string[]>([]);
  const [toDiscoverList, setToDiscoverList] = useState<string[]>([]);
  const [sidebarVisible, setSidebarVisible] = useState(false);
  const [, setSearchParams] = useSearchParams();
  const location = useLocation();
  const { record, recordLines } = useErrorLog();

  const updateGraph = ({ nodes: nextNodes, edges: nextEdges }: Graph) => {
    const next = { nodes: nextNodes, edges: nextEdges };
    graphRef.current = next;
    setNodes(nextNodes);
    setEdges(nextEdges);
    sessionStorage.setItem(CURRENT_SESSION_KEY, JSON.stringify(next));
  };
  updateGraphRef.current = updateGraph;

  const runExclusive = useCallback((task: () => Promise<void>) => {
    const run = chainRef.current.then(task, task);
    chainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
  }, []);

  const scheduleFit = () => {
    window.clearTimeout(fitTimer.current);
    fitTimer.current = window.setTimeout(() => {
      canvasRef.current?.fitNodesInView();
    }, 400);
  };

  const isFailed = (node: string) => failedNodes.includes(node);
  const isDiscovered = (node: string) =>
    nodes.some((n) => sameEntity(n.id, node));
  const isDisconnected = (nodeA: string, nodeB: string) =>
    areDisconnected({ nodes, edges }, nodeA, nodeB);
  const isInDiscoveryQueue = (node: string) => discoverQueue.includes(node);

  const showNotification = () => {
    const savedNotification = document.getElementById("notification");
    if (savedNotification) {
      savedNotification.style.display = "block";
      setTimeout(() => {
        savedNotification.style.display = "none";
      }, 5000);
    }
  };

  const saveSession = (name: string) => {
    setNotification(
      intl.formatMessage(
        { id: "saved_session" },
        { name: name.replace("session-", "") },
      ),
    );
    persistSession(canvasRef.current?.exportCanvas() as string);
    showNotification();
  };

  const onSessionSave = () => {
    const sessionName = sessionStorage.getItem("currentSessionName");
    if (sessionName) saveSession(sessionName);
    else showModal("save-title-modal");
  };

  const onEntityAdd = () => showModal("add-entity-modal");
  const onClearViewport = () => showModal("clear-viewport-modal");
  const onExport = () => showModal("export-modal");

  const onTCCopy = () => {
    if (!tc) return;
    navigator.clipboard.writeText(tc);
    setNotification(intl.formatMessage({ id: "trust_chain_copied" }));
    showNotification();
  };

  const onNodesRemove = (entities: string[]) => {
    updateGraph(_removeEntities({ nodes, edges }, entities));
  };

  const onModalError: ModalErrorHandler = (details, logged) => {
    if (logged && logged.length > 0) record(logged);
    else recordLines(details);

    if (isModalShowed("error-modal")) {
      const failed = [...(details || []), ...(errorDetails || [])];
      setErrorModalText(
        new Error(`Failed to discover ${failed.length} entities`),
      );
      setErrorDetails(failed);
      return;
    }

    setErrorModalText(
      new Error(`Failed to discover ${(details || []).length} entities`),
    );
    setErrorDetails(details);
    showModal("error-modal");
  };

  reportRef.current = (url: string, error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    const thrown = error instanceof Error ? error : new Error(message);
    onModalError(
      [`${url} - ${message}`],
      [loggedFromThrown("discovery", thrown, url)],
    );
  };

  const onEdgeAdd = (nodeA: string, nodeB: string) => {
    const nodeAData = nodes.find((node) => sameEntity(node.id, nodeA));
    const nodeBData = nodes.find((node) => sameEntity(node.id, nodeB));
    if (!nodeAData || !nodeBData) return;

    const isAuthorityHint = nodeAData.info.ec.payload.authority_hints?.some(
      (ah) => sameEntity(ah, nodeB),
    );

    updateGraph({
      nodes,
      edges: [
        ...edges,
        !isAuthorityHint
          ? genEdge(nodeAData.info, nodeBData.info)
          : genEdge(nodeBData.info, nodeAData.info),
      ],
    });
  };

  const onEdgeRemove = (id: string) => {
    updateGraph({ nodes, edges: edges.filter((edge) => edge.id !== id) });
  };

  const onNodesAdd = (entityIds: string[]) => {
    if (entityIds.length === 0) return;
    if (entityIds.length === 1) {
      setDiscoveryQueue([...discoverQueue, ...entityIds]);
      return;
    }
    setToDiscoverList(entityIds);
    showModal("warning-modal");
  };

  const onSelection = (node: string) => {
    setHighlighting(true);
    setActives([cleanEntityID(node)]);
    setSelections([cleanEntityID(node)]);
    setCurrentContextMenu(nodes.find((n) => sameEntity(n.id, node)));
    setTimeout(() => {
      setHighlighting(false);
      setSelections([]);
      setActives([]);
    }, 2000);
  };

  const openNodeMenu = (nodeId: string) => {
    const data = nodes.find((n) => sameEntity(n.id, nodeId));
    if (!data) return;
    setCurrentContextMenu(data);
    setSidebarVisible(true);
  };

  const openEdgeMenu = (edgeId: string) => {
    const data = edges.find((e) => e.id === edgeId);
    if (!data) return;
    setCurrentContextMenu(data);
    setSidebarVisible(true);
  };

  const toggleNodeSelection = (nodeId: string) => {
    if (selections.includes(nodeId)) {
      setSelections(selections.filter((n) => n !== nodeId));
      setActives(actives.filter((n) => n !== nodeId));
    } else {
      setSelections([nodeId, ...selections]);
      setActives([nodeId, ...actives]);
    }
  };

  const clearSelection = () => {
    if (highlighting || currentContextMenu) return;
    setActives([]);
    setSelections([]);
  };

  const clearViewport = () => {
    window.clearTimeout(fitTimer.current);
    graphRef.current = { nodes: [], edges: [] };
    setNodes([]);
    setEdges([]);
    setActives([]);
    setSelections([]);
    setFailedNodes([]);
    setDiscoveryQueue([]);
    setToDiscoverList([]);
    setSidebarVisible(false);
    setCurrentContextMenu(undefined);
    setTc(undefined);
    sessionStorage.removeItem(CURRENT_SESSION_KEY);
    sessionStorage.removeItem("currentSessionName");
    sessionStorage.removeItem(TRUST_ANCHOR_URL_KEY);
    sessionStorage.removeItem(PENDING_ADDITION_KEY);
    canvasRef.current?.resetControls(true);
  };

  useEffect(() => {
    if (location.pathname !== "/graphView") return;
    const reqQuery = location.search.replace("?", "").split("&");
    const node = reqQuery.find((q) => q.startsWith("node="));
    if (node) openNodeMenu(decodeURIComponent(node.split("=")[1]));
    const edge = reqQuery.find((q) => q.startsWith("edge="));
    if (edge) openEdgeMenu(decodeURIComponent(edge.split("=")[1]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location, nodes, edges]);

  useEffect(() => {
    setTc(evaluateTrustChain({ nodes, edges }, selections));
  }, [nodes, edges, selections]);

  useEffect(() => {
    const refresh = () => setReloadId((id) => id + 1);
    const onAdd = () => {
      runExclusive(async () => {
        const pending = claimPendingAddition();
        if (!pending) return;
        try {
          const next = await discoverInto(pending, graphRef.current);
          graphRef.current = next;
          updateGraphRef.current(next);
        } catch (error) {
          reportRef.current(pending.url, error);
        }
      });
    };
    window.addEventListener("trustAnchorUrl", refresh);
    window.addEventListener("currentSession", refresh);
    window.addEventListener("addToGraph", onAdd);
    return () => {
      window.removeEventListener("trustAnchorUrl", refresh);
      window.removeEventListener("currentSession", refresh);
      window.removeEventListener("addToGraph", onAdd);
    };
  }, [runExclusive]);

  useEffect(() => {
    let cancelled = false;
    const refit = readyRef.current;
    readyRef.current = false;

    runExclusive(async () => {
      let graph: Graph = { nodes: [], edges: [] };
      let loaded = false;
      try {
        if (cancelled) return;

        const storedView = sessionStorage.getItem(CURRENT_SESSION_KEY);
        if (storedView) {
          try {
            const imported = await importView(storedView);
            if (cancelled) return;
            if (imported.errors.length > 0) {
              record(
                imported.errors.map(([entity, error]) =>
                  loggedFromThrown("import", error, entity),
                ),
              );
              if (!isModalShowed("error-modal")) {
                setErrorModalText(
                  new Error(
                    intl.formatMessage({ id: "failed_to_load_some_entities" }),
                  ),
                );
                setErrorDetails(
                  imported.errors.map(
                    ([entity, error]) => `${entity} - ${error.message}`,
                  ),
                );
                showModal("error-modal");
              }
            }
            graph = imported.graph;
            loaded = true;
          } catch (error) {
            if (!cancelled) {
              onModalError(
                [intl.formatMessage({ id: "failed_to_load_current_session" })],
                [loggedFromThrown("import", error)],
              );
            }
            return;
          }
        } else {
          const storedTarget = readDiscoveryTarget(
            sessionStorage.getItem(TRUST_ANCHOR_URL_KEY),
          );
          if (storedTarget) {
            try {
              graph = await discoverInto(storedTarget, graph);
              loaded = true;
            } catch (error) {
              if (!cancelled) reportRef.current(storedTarget.url, error);
              return;
            }
          }
        }

        if (cancelled) return;

        for (;;) {
          const pending = claimPendingAddition();
          if (!pending) break;
          try {
            graph = await discoverInto(pending, graph);
            loaded = true;
          } catch (error) {
            if (!cancelled) reportRef.current(pending.url, error);
          }
        }

        if (cancelled || !loaded) return;
        graphRef.current = graph;
        updateGraphRef.current(graph);
        if (refit && graph.nodes.length > 0) scheduleFit();
      } finally {
        if (!cancelled) readyRef.current = true;
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(fitTimer.current);
    };
    // Reload when a stored session or trust anchor is published. The closure
    // reads the latest storage, intl, and error handler for that reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadId, runExclusive]);

  useEffect(() => {
    if (discoverQueue.length === 0) return;

    const [discovery, ...rest] = discoverQueue;

    discoverNodes([discovery], { nodes, edges }).then((result) => {
      if (result.failed.find((f) => f.entity === discovery)) {
        setFailedNodes([...failedNodes, discovery]);
        onModalError(
          result.failed.map((f) => `${f.entity} - ${f.error.message}`),
          result.failed.map((f) =>
            loggedFromThrown("discovery", f.error, f.entity),
          ),
        );
        setDiscoveryQueue(rest);
      }

      const data = currentContextMenu as GraphNode;
      const discoveredNode = result.graph.nodes.find((n) =>
        sameEntity(n.id, discovery),
      );

      if (!discoveredNode) {
        setDiscoveryQueue(rest);
        return;
      }

      discoveredNode.info.istanciatedFrom = currentContextMenu?.id;

      const isAuthorityHint = data.info.ec.payload.authority_hints?.some((ah) =>
        sameEntity(ah, discovery),
      );

      updateGraph({
        nodes: result.graph.nodes,
        edges: [
          ...result.graph.edges,
          isAuthorityHint
            ? genEdge(discoveredNode.info, data.info)
            : genEdge(data.info, discoveredNode.info),
        ],
      });
      setDiscoveryQueue(rest);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discoverQueue]);

  const value: GraphSessionValue = {
    canvasRef,
    nodes,
    edges,
    selections,
    actives,
    highlighting,
    tc,
    notification,
    sidebarVisible,
    currentContextMenu,
    errorModalText,
    errorDetails,
    setSelections,
    setActives,
    closeSidebar: () => setSidebarVisible(false),
    onSessionSave,
    onEntityAdd,
    onExport,
    onTCCopy,
    onNodesRemove,
    onModalError,
    onEdgeAdd,
    onEdgeRemove,
    onNodesAdd,
    onSelection,
    isFailed,
    isDiscovered,
    isDisconnected,
    isInDiscoveryQueue,
    acceptDiscoverList: () =>
      setDiscoveryQueue([...discoverQueue, ...toDiscoverList]),
    dismissDiscoverList: () => setToDiscoverList([]),
    exportGraph: (staticExport: boolean) =>
      downloadJsonFile(exportView({ nodes, edges }, staticExport)),
    saveNamedSession: (name: string) => {
      sessionStorage.setItem("currentSessionName", `session-${name}`);
      setNotification(
        intl.formatMessage(
          { id: "saved_session" },
          { name: name.replace("session-", "") },
        ),
      );
      persistSession(canvasRef.current?.exportCanvas() as string);
      showNotification();
    },
    addEntity: (entityID: string) => {
      discoverNode(entityID, { nodes, edges })
        .then(updateGraph)
        .catch((e) =>
          onModalError(
            [`${entityID} - ${e.message}`],
            [loggedFromThrown("discovery", e, entityID)],
          ),
        );
    },
    isValidUrl,
    openNodeMenu: (nodeId: string) => {
      setSearchParams({ node: nodeId });
      openNodeMenu(nodeId);
    },
    openEdgeMenu: (edgeId: string) => {
      setSearchParams({ edge: edgeId });
      openEdgeMenu(edgeId);
    },
    toggleNodeSelection,
    clearSelection,
    onClearViewport,
    clearViewport,
  };

  return (
    <GraphSessionContext.Provider value={value}>
      {children}
    </GraphSessionContext.Provider>
  );
};
