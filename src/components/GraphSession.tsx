import React, {
  createContext,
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
}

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
  const [update, setUpdate] = useState(false);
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
    setNodes(nextNodes);
    setEdges(nextEdges);
    sessionStorage.setItem(
      "currentSession",
      JSON.stringify({ nodes: nextNodes, edges: nextEdges }),
    );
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
    const refresh = () => setUpdate(true);
    window.addEventListener("trustAnchorUrl", refresh);
    window.addEventListener("currentSession", refresh);
    return () => {
      window.removeEventListener("trustAnchorUrl", refresh);
      window.removeEventListener("currentSession", refresh);
    };
  }, []);

  useEffect(() => {
    const view = sessionStorage.getItem("currentSession");

    if (view) {
      importView(view)
        .then(({ graph, errors: importErrors }) => {
          setUpdate(false);
          if (importErrors.length > 0) {
            record(
              importErrors.map(([entity, error]) =>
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
                importErrors.map(
                  ([entity, error]) => `${entity} - ${error.message}`,
                ),
              );
              showModal("error-modal");
            }
          }
          updateGraph(graph);
        })
        .catch((error) =>
          onModalError(
            [intl.formatMessage({ id: "failed_to_load_current_session" })],
            [loggedFromThrown("import", error)],
          ),
        );
      return;
    }

    const trustAnchorUrl = sessionStorage.getItem("trustAnchorUrl");
    if (!trustAnchorUrl) return;

    const { url, searchType } = JSON.parse(trustAnchorUrl);
    const discoveryGraph =
      searchType === "entity" ? traverseUp(url) : discoverNode(url);
    discoveryGraph
      .then(updateGraph)
      .catch((e) =>
        onModalError(
          [`${url} - ${e.message}`],
          [loggedFromThrown("discovery", e, url)],
        ),
      );
    setUpdate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update]);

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
  };

  return (
    <GraphSessionContext.Provider value={value}>
      {children}
    </GraphSessionContext.Provider>
  );
};
