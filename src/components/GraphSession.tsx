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
import { InternalGraphEdge, InternalGraphNode } from "reagraph";
import {
  discoverNode,
  evaluateTrustChain,
  exportView,
  importView,
  isAbortError,
  traverseUp,
} from "../lib/openid-federation/trustChain";
import {
  createSerialQueue,
  DISCOVERY_CONCURRENCY,
} from "../lib/openid-federation/requestPool";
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
import { entityStore } from "../lib/entity-store";
import {
  mayEnqueueDiscovery,
  MEMORY_SAMPLE_MS,
  MemorySample,
  readHeap,
  watchAction,
} from "../lib/memoryWatch";
import { useDiscoveryProgress } from "../lib/discoveryProgress";
import { refreshPageMeter, setLoadedEntities } from "../lib/pageMeter";
import { GraphViewportHandle, ViewEngineId } from "../lib/graph-view/types";
import {
  indexToGraph,
  isSessionIndex,
  slimGraph,
  toSessionIndex,
} from "../lib/graph-view/session";
import {
  claimPendingAddition,
  CURRENT_SESSION_KEY,
  DiscoveryTarget,
  PENDING_ADDITION_KEY,
  readDiscoveryTarget,
  TRUST_ANCHOR_URL_KEY,
} from "../lib/discoveryRequest";

export interface GraphSessionValue {
  viewportRef: React.RefObject<GraphViewportHandle | null>;
  nodes: GraphNode[];
  logosVisible: boolean;
  toggleLogos: () => void;
  setGapPx: (gap: number) => void;
  arrangeNodes: () => void;
  shrinkNodes: () => void;
  centerView: () => void;
  engine: ViewEngineId;
  setEngine: (engine: ViewEngineId) => void;
  expanded: string[];
  toggleExpanded: (id: string) => void;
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
  blockMemoryUse: () => void;
  resumeMemoryUse: () => void;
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

const readStoredGap = () => {
  const stored = Number(localStorage.getItem("node-gap"));
  return Number.isFinite(stored) && stored > 0 ? stored : 24;
};

export const GraphSessionProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const intl = useIntl();
  const viewportRef = useRef<GraphViewportHandle | null>(null);
  const gapRef = useRef(readStoredGap());
  const [logosVisible, setLogosVisible] = useState(true);
  const [engine, setEngineState] = useState<ViewEngineId>(() => {
    const stored = localStorage.getItem("view-engine");
    if (stored === "reagraph" || stored === "sigma") return stored;
    return "sigma";
  });
  const [expanded, setExpanded] = useState<string[]>([]);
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
  const menuRef = useRef(currentContextMenu);
  menuRef.current = currentContextMenu;
  const [errorModalText, setErrorModalText] = useState(new Error());
  const [errorDetails, setErrorDetails] = useState<string[] | undefined>(
    undefined,
  );
  const errorDetailsRef = useRef<string[] | undefined>(undefined);
  errorDetailsRef.current = errorDetails;
  const [discoverQueue, setDiscoveryQueue] = useState<string[]>([]);
  const inFlightRef = useRef(new Set<string>());
  const activeWorkersRef = useRef(0);
  const discoveryGeneration = useRef(0);
  const discoveryAbort = useRef(new AbortController());
  const progressRef = useRef({ done: 0, total: 0 });
  const stopDiscoveryRef = useRef<() => void>(() => {});
  const { setRun: setDiscoveryRun } = useDiscoveryProgress();
  const pumpGraphRef = useRef<Graph | undefined>(undefined);
  const memoryBlockedRef = useRef(false);
  const memoryPausedRef = useRef(false);
  const memoryHistory = useRef<MemorySample[]>([]);
  const growthReleased = useRef(false);
  const memoryDialogSettled = useRef(false);
  const [memoryGate, setMemoryGate] = useState(0);
  const discoveryMerge = useRef(createSerialQueue());
  const [toDiscoverList, setToDiscoverList] = useState<string[]>([]);
  const [sidebarVisible, setSidebarVisible] = useState(false);
  const [, setSearchParams] = useSearchParams();
  const location = useLocation();
  const { record, recordLines, dialogSuppressed } = useErrorLog();
  const dialogSuppressedRef = useRef(dialogSuppressed);
  dialogSuppressedRef.current = dialogSuppressed;

  const updateGraph = (next: Graph) => {
    const grew = next.nodes.length > graphRef.current.nodes.length;
    const slim = slimGraph(next);
    // Topology is visible to the next discovery immediately. React state
    // follows the IndexedDB write, in call order, so a reload can hydrate.
    graphRef.current = slim;
    const stored = entityStore.putGraph(next);
    const publish = () => {
      setNodes(slim.nodes);
      setEdges(slim.edges);
      try {
        sessionStorage.setItem(
          CURRENT_SESSION_KEY,
          JSON.stringify(toSessionIndex(next)),
        );
      } catch {
        // IndexedDB already holds the entity payloads. The slim index is the
        // only sessionStorage copy, and a quota error leaves that store intact.
      }
      if (grew) scheduleArrange();
    };
    chainRef.current = chainRef.current.then(() =>
      stored.then(publish, publish),
    );
  };
  updateGraphRef.current = updateGraph;

  const runExclusive = useCallback((task: () => Promise<void>) => {
    const run = chainRef.current.then(task, task);
    chainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
  }, []);

  const scheduleArrange = () => {
    window.clearTimeout(fitTimer.current);
    fitTimer.current = window.setTimeout(() => {
      viewportRef.current?.arrange(gapRef.current);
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
    persistSession(viewportRef.current?.exportImage() || "");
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

    if (dialogSuppressedRef.current) return;

    const shown = isModalShowed("error-modal");
    const next = shown
      ? [...(details || []), ...(errorDetailsRef.current || [])]
      : details;
    errorDetailsRef.current = next;
    setErrorModalText(
      new Error(`Failed to discover ${(next || []).length} entities`),
    );
    setErrorDetails(next);
    if (!shown) showModal("error-modal");
  };
  const onModalErrorRef = useRef(onModalError);
  onModalErrorRef.current = onModalError;

  reportRef.current = (url: string, error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    const thrown = error instanceof Error ? error : new Error(message);
    onModalError(
      [`${url} - ${message}`],
      [loggedFromThrown("discovery", thrown, url)],
    );
  };

  const onEdgeAdd = (nodeA: string, nodeB: string) => {
    void entityStore.hydrate(graphRef.current, [nodeA, nodeB]).then((full) => {
      const nodeAData = full.nodes.find((node) => sameEntity(node.id, nodeA));
      const nodeBData = full.nodes.find((node) => sameEntity(node.id, nodeB));
      if (!nodeAData?.info || !nodeBData?.info) return;

      const isAuthorityHint = nodeAData.info.ec.payload.authority_hints?.some(
        (ah) => sameEntity(ah, nodeB),
      );

      updateGraph({
        nodes: full.nodes,
        edges: [
          ...full.edges,
          !isAuthorityHint
            ? genEdge(nodeAData.info, nodeBData.info)
            : genEdge(nodeBData.info, nodeAData.info),
        ],
      });
    });
  };

  const onEdgeRemove = (id: string) => {
    updateGraph({ nodes, edges: edges.filter((edge) => edge.id !== id) });
  };

  const publishProgress = () => {
    const { done, total } = progressRef.current;
    if (total <= 0 || done >= total) {
      progressRef.current = { done: 0, total: 0 };
      setDiscoveryRun(null);
      return;
    }
    setDiscoveryRun({
      done,
      total,
      stop: () => stopDiscoveryRef.current(),
    });
  };

  const enqueueDiscovery = (ids: string[]) => {
    if (!mayEnqueueDiscovery(memoryBlockedRef.current)) {
      memoryPausedRef.current = true;
      if (!isModalShowed("memory-pressure-modal"))
        showModal("memory-pressure-modal");
      return;
    }
    const known = new Set([...discoverQueue, ...inFlightRef.current]);
    const fresh = ids.filter((id) => id && !known.has(id));
    if (fresh.length === 0) return;
    progressRef.current = {
      done: progressRef.current.done,
      total: progressRef.current.total + fresh.length,
    };
    setDiscoveryQueue((queue) => {
      const queued = new Set(queue);
      const extra = fresh.filter((id) => !queued.has(id));
      return extra.length === 0 ? queue : [...queue, ...extra];
    });
    publishProgress();
  };

  const onNodesAdd = (entityIds: string[]) => {
    if (entityIds.length === 0) return;
    if (entityIds.length === 1) {
      enqueueDiscovery(entityIds);
      return;
    }
    setToDiscoverList(entityIds);
    showModal("warning-modal");
  };

  const onSelection = (node: string) => {
    setHighlighting(true);
    setActives([cleanEntityID(node)]);
    setSelections([cleanEntityID(node)]);
    const data = graphRef.current.nodes.find((n) => sameEntity(n.id, node));
    if (data) {
      entityStore.hold(node);
      void entityStore.get(node).then((info) => {
        if (!info) {
          entityStore.release(node);
          return;
        }
        setCurrentContextMenu({ ...data, info } as GraphNode);
        setSidebarVisible(true);
      });
    }
    setTimeout(() => {
      setHighlighting(false);
      setSelections([]);
      setActives([]);
    }, 2000);
  };

  const openNodeMenu = (nodeId: string) => {
    const data = graphRef.current.nodes.find((n) => sameEntity(n.id, nodeId));
    if (!data) return;
    entityStore.hold(nodeId);
    void entityStore.get(nodeId).then((info) => {
      if (!info) {
        entityStore.release(nodeId);
        return;
      }
      setCurrentContextMenu({ ...data, info } as GraphNode);
      setSidebarVisible(true);
    });
  };

  const openEdgeMenu = (edgeId: string) => {
    const data = graphRef.current.edges.find((e) => e.id === edgeId);
    if (!data) return;
    entityStore.hold(edgeId);
    void entityStore.getStatement(edgeId).then((statement) => {
      setCurrentContextMenu(
        statement ? { ...data, subStatement: statement } : data,
      );
      setSidebarVisible(true);
    });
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

  const resetDiscovery = () => {
    discoveryAbort.current.abort();
    discoveryAbort.current = new AbortController();
    discoveryGeneration.current += 1;
    inFlightRef.current = new Set();
    activeWorkersRef.current = 0;
    pumpGraphRef.current = undefined;
    progressRef.current = { done: 0, total: 0 };
    setDiscoveryRun(null);
  };
  stopDiscoveryRef.current = () => {
    resetDiscovery();
    setDiscoveryQueue([]);
  };

  const closeSidebar = () => {
    const menu = menuRef.current;
    if (menu) entityStore.release(menu.id);
    setCurrentContextMenu(undefined);
    setSidebarVisible(false);
  };

  const clearViewport = () => {
    window.clearTimeout(fitTimer.current);
    resetDiscovery();
    entityStore.releaseAll();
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
    viewportRef.current?.reset();
  };

  useEffect(() => {
    if (location.pathname !== "/graphView") return;
    const reqQuery = location.search.replace("?", "").split("&");
    const node = reqQuery.find((q) => q.startsWith("node="));
    if (node) {
      const nodeId = decodeURIComponent(node.split("=")[1]);
      const open = menuRef.current as GraphNode | undefined;
      if (!open?.info || !sameEntity(open.id, nodeId)) openNodeMenu(nodeId);
    }
    const edge = reqQuery.find((q) => q.startsWith("edge="));
    if (edge) {
      const edgeId = decodeURIComponent(edge.split("=")[1]);
      const open = menuRef.current as GraphEdge | undefined;
      if (!open || !("source" in open) || open.id !== edgeId)
        openEdgeMenu(edgeId);
    }
  }, [location, nodes, edges]);

  useEffect(() => {
    let cancelled = false;
    void entityStore.hydrate(graphRef.current, selections).then((full) => {
      if (!cancelled) setTc(evaluateTrustChain(full, selections));
    });
    return () => {
      cancelled = true;
    };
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
            const parsed = JSON.parse(storedView) as unknown;
            if (isSessionIndex(parsed)) {
              graph = indexToGraph(parsed);
              loaded = graph.nodes.length > 0;
            } else {
              const imported = await importView(storedView);
              if (cancelled) return;
              if (imported.errors.length > 0) {
                record(
                  imported.errors.map(([entity, error]) =>
                    loggedFromThrown("import", error, entity),
                  ),
                );
                if (
                  !dialogSuppressedRef.current &&
                  !isModalShowed("error-modal")
                ) {
                  setErrorModalText(
                    new Error(
                      intl.formatMessage({
                        id: "failed_to_load_some_entities",
                      }),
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
            }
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
        if (refit && graph.nodes.length > 0) scheduleArrange();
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

  const finishDiscovery = (discovery: string, generation: number) => {
    if (discoveryGeneration.current !== generation) return;
    inFlightRef.current.delete(discovery);
    activeWorkersRef.current = Math.max(0, activeWorkersRef.current - 1);
    progressRef.current = {
      done: progressRef.current.done + 1,
      total: progressRef.current.total,
    };
    setDiscoveryQueue((queue) => queue.filter((id) => id !== discovery));
    publishProgress();
  };

  const ensurePumpGraph = (): Promise<Graph> => {
    if (!pumpGraphRef.current)
      pumpGraphRef.current = slimGraph(graphRef.current);
    return Promise.resolve(pumpGraphRef.current);
  };

  const publishDiscovery = (
    discovery: string,
    discovered: Graph,
    menu: InternalGraphNode | InternalGraphEdge | undefined,
  ) => {
    const current = pumpGraphRef.current;
    if (!current) return;
    let nodes = current.nodes;
    for (const node of discovered.nodes) {
      if (!nodes.some((existing) => existing.id === node.id)) {
        nodes = [...nodes, node];
      }
    }
    let edges = current.edges;
    const discoveredNode = nodes.find((node) => sameEntity(node.id, discovery));
    const data = menu as GraphNode | undefined;
    if (discoveredNode?.info && data?.info) {
      discoveredNode.info.istanciatedFrom = menu?.id;
      const isAuthorityHint = data.info.ec.payload.authority_hints?.some(
        (hint) => sameEntity(hint, discovery),
      );
      edges = [
        ...edges,
        isAuthorityHint
          ? genEdge(discoveredNode.info, data.info)
          : genEdge(data.info, discoveredNode.info),
      ];
    }
    const next = { nodes, edges };
    updateGraphRef.current(next);
    // The store keeps the statements. The pump keeps its own topology copy, so
    // a full subordinate load does not retain every payload until the queue drains.
    pumpGraphRef.current = slimGraph(graphRef.current);
  };

  const settleDiscovery = async (discovery: string, generation: number) => {
    if (discoveryGeneration.current !== generation) return;
    const base = pumpGraphRef.current;
    const menu = menuRef.current;
    if (!base) {
      await discoveryMerge.current(() => {
        finishDiscovery(discovery, generation);
      });
      return;
    }

    const signal = discoveryAbort.current.signal;
    try {
      const discovered = await discoverNode(discovery, base, signal);
      await discoveryMerge.current(() => {
        if (discoveryGeneration.current !== generation) return;
        publishDiscovery(discovery, discovered, menu);
        finishDiscovery(discovery, generation);
      });
    } catch (thrown) {
      if (discoveryGeneration.current !== generation || isAbortError(thrown)) {
        return;
      }
      await discoveryMerge.current(() => {
        if (discoveryGeneration.current !== generation) return;
        const error =
          thrown instanceof Error ? thrown : new Error(String(thrown));
        setFailedNodes((prev) =>
          prev.includes(discovery) ? prev : [...prev, discovery],
        );
        onModalErrorRef.current(
          [`${discovery} - ${error.message}`],
          [loggedFromThrown("discovery", thrown, discovery)],
        );
        finishDiscovery(discovery, generation);
      });
    }
  };

  useEffect(() => {
    if (memoryBlockedRef.current || memoryPausedRef.current) return;
    if (discoverQueue.length === 0 && activeWorkersRef.current === 0) {
      pumpGraphRef.current = undefined;
      return;
    }

    const pending = discoverQueue.filter((id) => !inFlightRef.current.has(id));
    const room = DISCOVERY_CONCURRENCY - activeWorkersRef.current;
    if (pending.length === 0 || room <= 0) return;

    const batch = pending.slice(0, room);
    const generation = discoveryGeneration.current;
    for (const id of batch) inFlightRef.current.add(id);
    activeWorkersRef.current += batch.length;

    void (async () => {
      try {
        await ensurePumpGraph();
      } catch (thrown) {
        await discoveryMerge.current(() => {
          if (discoveryGeneration.current !== generation) return;
          const error =
            thrown instanceof Error ? thrown : new Error(String(thrown));
          for (const discovery of batch) {
            setFailedNodes((prev) =>
              prev.includes(discovery) ? prev : [...prev, discovery],
            );
            onModalErrorRef.current(
              [`${discovery} - ${error.message}`],
              [loggedFromThrown("discovery", thrown, discovery)],
            );
            finishDiscovery(discovery, generation);
          }
        });
        return;
      }
      if (discoveryGeneration.current !== generation) return;
      await Promise.all(
        batch.map((discovery) => settleDiscovery(discovery, generation)),
      );
    })();
    // The pump reads the queue and keeps in-flight ids on refs. Restarting
    // it for every closure change would discover the same entity twice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discoverQueue, memoryGate]);

  useEffect(() => {
    setLoadedEntities(nodes.length);
  }, [nodes.length]);

  useEffect(() => () => setLoadedEntities(0), []);

  useEffect(() => {
    const tick = () => {
      try {
        const account = entityStore.account();
        const sample: MemorySample = {
          bytes: account.bytes,
          open: account.open,
          ...readHeap(),
        };
        const history = [...memoryHistory.current, sample].slice(-6);
        memoryHistory.current = history;
        const action = watchAction(history, growthReleased.current);
        if (action === "release") {
          entityStore.releaseUnpinned();
          growthReleased.current = true;
          memoryDialogSettled.current = false;
          return;
        }
        if (action === "ok") {
          growthReleased.current = false;
          memoryDialogSettled.current = false;
          return;
        }
        if (memoryDialogSettled.current) return;
        memoryDialogSettled.current = true;
        memoryPausedRef.current = true;
        if (!isModalShowed("memory-pressure-modal"))
          showModal("memory-pressure-modal");
      } finally {
        refreshPageMeter();
      }
    };
    const timer = window.setInterval(tick, MEMORY_SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, []);

  const value: GraphSessionValue = {
    viewportRef,
    nodes,
    edges,
    logosVisible,
    toggleLogos: () => setLogosVisible((visible) => !visible),
    setGapPx: (gap: number) => {
      const next = Number.isFinite(gap) && gap > 0 ? gap : 24;
      gapRef.current = next;
      localStorage.setItem("node-gap", String(next));
    },
    arrangeNodes: () => viewportRef.current?.arrange(gapRef.current),
    shrinkNodes: () => viewportRef.current?.shrink(gapRef.current),
    centerView: () => viewportRef.current?.center(),
    engine,
    setEngine: (next: ViewEngineId) => {
      localStorage.setItem("view-engine", next);
      setEngineState(next);
    },
    expanded,
    toggleExpanded: (id: string) =>
      setExpanded((current) =>
        current.includes(id)
          ? current.filter((item) => item !== id)
          : [...current, id],
      ),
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
    closeSidebar,
    blockMemoryUse: () => {
      memoryBlockedRef.current = true;
      memoryPausedRef.current = true;
      stopDiscoveryRef.current();
      entityStore.releaseUnpinned();
    },
    resumeMemoryUse: () => {
      memoryBlockedRef.current = false;
      memoryPausedRef.current = false;
      growthReleased.current = false;
      setMemoryGate((gate) => gate + 1);
    },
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
    acceptDiscoverList: () => {
      enqueueDiscovery(toDiscoverList);
      setToDiscoverList([]);
    },
    dismissDiscoverList: () => setToDiscoverList([]),
    exportGraph: (staticExport: boolean) => {
      void entityStore.hydrate(graphRef.current).then((full) => {
        try {
          downloadJsonFile(exportView(full, staticExport));
        } finally {
          entityStore.releaseUnpinned();
        }
      });
    },
    saveNamedSession: (name: string) => {
      sessionStorage.setItem("currentSessionName", `session-${name}`);
      setNotification(
        intl.formatMessage(
          { id: "saved_session" },
          { name: name.replace("session-", "") },
        ),
      );
      persistSession(viewportRef.current?.exportImage() || "");
      showNotification();
    },
    addEntity: (entityID: string) => {
      void entityStore
        .hydrate(graphRef.current)
        .then((full) => discoverNode(entityID, full))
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
