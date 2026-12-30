import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  fetchEdgeStatement,
  importView,
  isAbortError,
  traverseUp,
} from "../lib/openid-federation/trustChain";
import { NodeInfo, SubordianteStatement } from "../lib/openid-federation/types";
import {
  DeltaEvent,
  DeltaTally,
  EntityFingerprint,
  diffEntity,
  fingerprintOf,
  formatDelta,
  membershipDelta,
  pruneDetached,
  trackDelta,
} from "../lib/federationDelta";
import {
  createSerialQueue,
  DISCOVERY_CONCURRENCY,
} from "../lib/openid-federation/requestPool";
import { Graph, GraphEdge, GraphNode } from "../lib/graph-data/types";
import {
  DiscoveryOrigin,
  edgeBetween,
  isEdge,
  linkDiscovery,
  removeEntities as _removeEntities,
  statementFill,
  subordinateClosure,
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
import { intermediateSubordinates } from "../lib/openid-federation/utils";
import { useErrorLog } from "../lib/errorLog";
import { entityStore } from "../lib/entity-store";
import {
  discoveryHeld,
  mayEnqueueDiscovery,
  MEMORY_SAMPLE_MS,
  MemorySample,
  readHeap,
  watchAction,
} from "../lib/memoryWatch";
import { useMemoryUnlock } from "../lib/memoryUnlock";
import { discoveryCounts } from "../lib/discoveryCounts";
import { useDiscoveryProgress } from "../lib/discoveryProgress";
import { refreshPageMeter, setLoadedEntities } from "../lib/pageMeter";
import {
  DEFAULT_VIEW_ENGINE,
  GraphViewportHandle,
  LayoutKind,
  ViewEngineId,
  ViewMoveChange,
  ViewPoint,
} from "../lib/graph-view/types";
import { LiveGraph, PUBLISH_MS } from "../lib/graph-view/liveGraph";
import {
  canRedoHistory,
  canUndoHistory,
  emptyViewHistory,
  pushViewCommand,
  redoHistory,
  undoHistory,
  ViewCommand,
  ViewHistory,
  ViewMove,
  ViewRemoval,
} from "../lib/graph-view/history";
import { indexToGraph, isSessionIndex } from "../lib/graph-view/session";
import {
  claimPendingAddition,
  CURRENT_SESSION_KEY,
  DiscoveryTarget,
  isSessionImportRef,
  isSessionIndexRef,
  PENDING_ADDITION_KEY,
  readDiscoveryTarget,
  SESSION_INDEX_REF,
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
  layoutNodes: (kind: LayoutKind) => void;
  resetArrangement: () => void;
  centerView: () => void;
  engine: ViewEngineId;
  setEngine: (engine: ViewEngineId) => void;
  expanded: string[];
  revealed: string[];
  toggleExpanded: (id: string) => void;
  revealFiltered: (ids: string[]) => void;
  holdRevealed: (ids: string | string[]) => void;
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
  consumeMemoryBlock: () => boolean;
  onSessionSave: () => void;
  onEntityAdd: () => void;
  onExport: () => void;
  onTCCopy: () => void;
  onNodesRemove: (entities: string[]) => void;
  onModalError: ModalErrorHandler;
  onEdgeAdd: (nodeA: string, nodeB: string) => void;
  onEdgeRemove: (id: string) => void;
  onNodesAdd: (nodes: string[], descend?: boolean) => void;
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
  onRemoveSelected: () => void;
  onRemoveSelectedSubordinates: () => void;
  clearViewport: () => void;
  updating: boolean;
  onUpdateFederation: () => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  onViewCommit: (changes: ViewMoveChange[]) => void;
}

interface FederationUpdateRun {
  epoch: Map<string, number>;
  baseline: Map<string, EntityFingerprint>;
  statements: Map<string, { jwt?: string; valid?: boolean }>;
  tally: DeltaTally;
}

const emptyTally = (): DeltaTally => ({
  added: new Set(),
  removed: new Set(),
  changed: new Set(),
});

const sameIds = (left: readonly string[], right: readonly string[]) => {
  if (left.length !== right.length) return false;
  const seen = new Set(right);
  return left.every((id) => seen.has(id));
};

const withoutIds = (current: string[], removed: Set<string>) => {
  const next = current.filter((id) => !removed.has(cleanEntityID(id)));
  return next.length === current.length ? current : next;
};

const discoverInto = async (target: DiscoveryTarget, graph: Graph) => {
  if (target.searchType === "entity")
    return traverseUp(target.url, undefined, graph);
  const discovered = await discoverNode(target.url, graph);
  return linkDiscovery(
    { nodes: [...graph.nodes], edges: [...graph.edges] },
    discovered,
    target.url,
    undefined,
  );
};

const sessionPointer = () => JSON.stringify(SESSION_INDEX_REF);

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
  const [viewHistory, setViewHistory] = useState<ViewHistory>(emptyViewHistory);
  const viewHistoryRef = useRef(viewHistory);
  viewHistoryRef.current = viewHistory;
  const undoRef = useRef<() => void>(() => undefined);
  const redoRef = useRef<() => void>(() => undefined);
  const commitHistory = (next: ViewHistory) => {
    viewHistoryRef.current = next;
    setViewHistory(next);
  };
  const clearHistory = () => {
    if (
      viewHistoryRef.current.entries.length === 0 &&
      viewHistoryRef.current.cursor === 0
    )
      return;
    commitHistory(emptyViewHistory());
  };
  useEffect(() => {
    const typing = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || typing(event.target)) return;
      const meta = event.ctrlKey || event.metaKey;
      if (!meta || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "z" && event.shiftKey) {
        event.preventDefault();
        redoRef.current();
        return;
      }
      if (key === "z") {
        event.preventDefault();
        undoRef.current();
        return;
      }
      if (key === "y" && !event.shiftKey) {
        event.preventDefault();
        redoRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [logosVisible, setLogosVisible] = useState(true);
  const [engine, setEngineState] = useState<ViewEngineId>(() => {
    const stored = localStorage.getItem("view-engine");
    if (stored === "reagraph" || stored === "sigma") return stored;
    return DEFAULT_VIEW_ENGINE;
  });
  const [expanded, setExpanded] = useState<string[]>([]);
  const [pinnedReveal, setPinnedReveal] = useState<string[]>([]);
  const [filterReveal, setFilterReveal] = useState<string[]>([]);
  const [reloadId, setReloadId] = useState(0);
  const liveRef = useRef(new LiveGraph());
  const graphRef = useRef<Graph>(liveRef.current.graph);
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
  const [failedTick, setFailedTick] = useState(0);
  const failedIds = useRef(new Set<string>());
  const [currentContextMenu, setCurrentContextMenu] = useState<
    InternalGraphNode | InternalGraphEdge | undefined
  >(undefined);
  const menuRef = useRef(currentContextMenu);
  menuRef.current = currentContextMenu;
  const afterRemoveRef = useRef<(ids: string[]) => void>(() => undefined);
  const [errorModalText, setErrorModalText] = useState(new Error());
  const [errorDetails, setErrorDetails] = useState<string[] | undefined>(
    undefined,
  );
  const errorDetailsRef = useRef<string[] | undefined>(undefined);
  errorDetailsRef.current = errorDetails;
  const [pumpEpoch, setPumpEpoch] = useState(0);
  const queueRef = useRef<string[]>([]);
  const inFlightRef = useRef(new Set<string>());
  const discoveryOrigins = useRef(new Map<string, DiscoveryOrigin>());
  const descendIds = useRef(new Set<string>());
  const expandedIntermediates = useRef(new Set<string>());
  const descendDiscoverRef = useRef(false);
  const activeWorkersRef = useRef(0);
  const discoveryGeneration = useRef(0);
  const discoveryAbort = useRef(new AbortController());
  const stopDiscoveryRef = useRef<() => void>(() => {});
  const openNodeMenuRef = useRef<(nodeId: string) => void>(() => undefined);
  const openEdgeMenuRef = useRef<(edgeId: string) => void>(() => undefined);
  const { setRun: setDiscoveryRun } = useDiscoveryProgress();
  const pumpGraphRef = useRef<Graph | undefined>(undefined);
  const flushTimer = useRef<number | undefined>(undefined);
  const arrangePending = useRef(false);
  const graphGeneration = useRef(0);
  const memoryBlockedRef = useRef(false);
  const memoryPausedRef = useRef(false);
  const memoryBlockClose = useRef(false);
  const memoryHistory = useRef<MemorySample[]>([]);
  const growthReleased = useRef(false);
  const memoryDialogSettled = useRef(false);
  const [memoryGate, setMemoryGate] = useState(0);
  const discoveryMerge = useRef(createSerialQueue());
  const [toDiscoverList, setToDiscoverList] = useState<string[]>([]);
  const [sidebarVisible, setSidebarVisible] = useState(false);
  const [, setSearchParams] = useSearchParams();
  const location = useLocation();
  // Bumped on every open and on close, so a fetch started earlier cannot show
  // the window after the user has dismissed it.
  const inspectionRequest = useRef(0);
  // Node or edge the user closed. Graph updates must not open it again.
  // Cleared only when the URL asks for a different target, or the user opens one.
  const suppressedTarget = useRef<string | null>(null);
  // Target already being fetched. Graph and URL updates must not start a second
  // fetch that cancels this one before the payload is stored.
  const pendingInspection = useRef<string | null>(null);
  const { record, recordLines, dialogSuppressed } = useErrorLog();
  const intlRef = useRef(intl);
  intlRef.current = intl;
  const recordRef = useRef(record);
  recordRef.current = record;
  const updateRunRef = useRef<FederationUpdateRun | null>(null);
  const updateStarting = useRef(false);
  const [updating, setUpdating] = useState(false);
  const { unlocked: memoryUnlocked, setUnlocked: setMemoryUnlocked } =
    useMemoryUnlock();
  const memoryUnlockedRef = useRef(memoryUnlocked);
  memoryUnlockedRef.current = memoryUnlocked;
  const dialogSuppressedRef = useRef(dialogSuppressed);
  dialogSuppressedRef.current = dialogSuppressed;

  const markSession = () => {
    let importing = false;
    try {
      const previous = sessionStorage.getItem(CURRENT_SESSION_KEY);
      if (previous && previous.length < 64) {
        try {
          importing = isSessionImportRef(JSON.parse(previous));
        } catch {
          importing = false;
        }
      }
      const pointer = sessionPointer();
      if (previous !== pointer)
        sessionStorage.setItem(CURRENT_SESSION_KEY, pointer);
      if (importing) void entityStore.clearPendingImport();
    } catch {
      // The pointer is a few dozen bytes. A quota error leaves IndexedDB as
      // the copy a reload reads once the pointer can be stored.
    }
  };

  const publishProgress = () => {
    const loaded = liveRef.current.graph.nodes.length;
    setLoadedEntities(loaded);
    const pending = queueRef.current.length + inFlightRef.current.size;
    const counts = discoveryCounts(loaded, pending);
    if (!counts) {
      setDiscoveryRun(null);
      return;
    }
    setDiscoveryRun({
      done: counts.done,
      total: counts.total,
      stop: () => stopDiscoveryRef.current(),
    });
  };

  const showGraph = () => {
    const graph = liveRef.current.graph;
    graphRef.current = graph;
    setNodes(graph.nodes.slice());
    setEdges(graph.edges.slice());
    publishProgress();
  };

  const publishWrite = (generation: number) => {
    if (graphGeneration.current !== generation) return;
    const write = liveRef.current.take();
    const snapshot = liveRef.current.graph;
    graphRef.current = snapshot;
    const run = async () => {
      if (graphGeneration.current !== generation) return;
      if (write?.clear) await entityStore.clearTopology();
      if (graphGeneration.current !== generation) return;
      if (write) {
        await entityStore.deleteTopology(write.dropNodes, write.dropEdges);
        await entityStore.putTopology(write.nodes, write.edges);
        await entityStore.putGraph(write.payloads);
      }
      if (graphGeneration.current !== generation) return;
      markSession();
      setNodes(snapshot.nodes.slice());
      setEdges(snapshot.edges.slice());
      if (arrangePending.current) {
        arrangePending.current = false;
        scheduleArrange();
      }
    };
    chainRef.current = chainRef.current.then(run, run);
  };

  const scheduleFlush = () => {
    if (flushTimer.current !== undefined) return;
    const generation = graphGeneration.current;
    flushTimer.current = window.setTimeout(() => {
      flushTimer.current = undefined;
      publishWrite(generation);
    }, PUBLISH_MS);
  };

  const flushNow = () => {
    if (flushTimer.current !== undefined) {
      window.clearTimeout(flushTimer.current);
      flushTimer.current = undefined;
    }
    publishWrite(graphGeneration.current);
    return chainRef.current;
  };

  const updateGraph = (next: Graph) => {
    const grew = next.nodes.length > liveRef.current.graph.nodes.length;
    liveRef.current.diff(next);
    if (grew) arrangePending.current = true;
    showGraph();
    scheduleFlush();
  };
  updateGraphRef.current = updateGraph;

  const replaceGraph = (next: Graph) => {
    clearHistory();
    liveRef.current.replace(next);
    arrangePending.current = next.nodes.length > 0;
    showGraph();
    scheduleFlush();
  };

  const adoptGraph = (next: Graph) => {
    clearHistory();
    liveRef.current.adopt(next);
    showGraph();
    markSession();
  };

  const runExclusive = useCallback((task: () => Promise<void>) => {
    const run = chainRef.current.then(task, task);
    chainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
  }, []);

  const scheduleArrange = (record = false) => {
    window.clearTimeout(fitTimer.current);
    fitTimer.current = window.setTimeout(() => {
      viewportRef.current?.arrange(gapRef.current, record);
    }, 400);
  };

  const isFailed = (node: string) => {
    void failedTick;
    return failedIds.current.has(cleanEntityID(node));
  };
  const markFailed = (discovery: string) => {
    const key = cleanEntityID(discovery);
    liveRef.current.forgetQueued(key);
    if (failedIds.current.has(key)) return;
    failedIds.current.add(key);
    setFailedTick((tick) => tick + 1);
  };
  const isDiscovered = (node: string) => liveRef.current.hasNode(node);
  const isDisconnected = (nodeA: string, nodeB: string) =>
    !liveRef.current.links(nodeA, nodeB);
  const isInDiscoveryQueue = (node: string) => liveRef.current.isQueued(node);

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
    const image = viewportRef.current?.exportImage() || "";
    void flushNow().then(async () => {
      await entityStore.snapshotTopology(name);
      await persistSession(image);
    });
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

  const dropNodes = (entities: string[]) => {
    const ids = entities.filter((id) => id);
    if (ids.length === 0) return;
    updateGraph(_removeEntities(liveRef.current.graph, ids));
    afterRemoveRef.current(ids);
  };

  const rememberRemoval = (nodes: GraphNode[], edges: GraphEdge[]) => {
    if (nodes.length === 0 && edges.length === 0) return;
    const captured = viewportRef.current?.capturePositions();
    const positions: { id: string; at: ViewPoint }[] = [];
    for (const node of nodes) {
      const at = captured?.get(node.id);
      if (!at) continue;
      positions.push({ id: node.id, at: { x: at.x, y: at.y, z: at.z } });
    }
    commitHistory(
      pushViewCommand(viewHistoryRef.current, {
        kind: "remove",
        nodes: nodes.map((node) => ({ ...node })),
        edges: edges.map((edge) => ({ ...edge })),
        positions,
      }),
    );
  };

  const onNodesRemove = (entities: string[]) => {
    const ids = entities.filter((id) => id);
    if (ids.length === 0) return;
    const removed = new Set(ids.map((id) => cleanEntityID(id)));
    const graph = liveRef.current.graph;
    rememberRemoval(
      graph.nodes.filter((node) => removed.has(cleanEntityID(node.id))),
      graph.edges.filter(
        (edge) =>
          removed.has(cleanEntityID(edge.source)) ||
          removed.has(cleanEntityID(edge.target)),
      ),
    );
    dropNodes(ids);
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

      const parent = isAuthorityHint ? nodeBData : nodeAData;
      const child = isAuthorityHint ? nodeAData : nodeBData;
      updateGraph({
        nodes: full.nodes,
        edges: [...full.edges, edgeBetween(parent, child)],
      });
    });
  };

  const onEdgeRemove = (id: string) => {
    const edge = liveRef.current.graph.edges.find((item) => item.id === id);
    if (edge) rememberRemoval([], [edge]);
    updateGraph({
      nodes: liveRef.current.graph.nodes,
      edges: liveRef.current.graph.edges.filter((item) => item.id !== id),
    });
  };

  const formatUpdate = (id: string, values?: Record<string, string | number>) =>
    intlRef.current.formatMessage({ id }, values);

  const emitDeltas = (events: DeltaEvent[]) => {
    if (events.length === 0) return;
    const run = updateRunRef.current;
    if (run) {
      for (const event of events) trackDelta(run.tally, event);
    }
    recordRef.current(events.map((event) => formatDelta(event, formatUpdate)));
  };

  const finishFederationUpdate = () => {
    const run = updateRunRef.current;
    if (!run) return;
    updateRunRef.current = null;
    setUpdating(false);
    recordRef.current([
      formatDelta(
        {
          kind: "summary",
          added: run.tally.added.size,
          removed: run.tally.removed.size,
          changed: run.tally.changed.size,
        },
        formatUpdate,
      ),
    ]);
  };
  const finishFederationUpdateRef = useRef(finishFederationUpdate);
  finishFederationUpdateRef.current = finishFederationUpdate;

  const statementTargets = (parentId: string) => {
    const run = updateRunRef.current;
    if (!run) return [];
    return liveRef.current.graph.edges
      .filter((edge) => {
        if (!sameEntity(edge.source, parentId)) return false;
        return run.statements.get(edge.id)?.jwt !== undefined;
      })
      .map((edge) => ({ edgeId: edge.id, childId: edge.target }));
  };

  const applyStatements = (
    fetched: { edgeId: string; statement: SubordianteStatement }[],
  ) => {
    const run = updateRunRef.current;
    if (!run || fetched.length === 0) return;
    const events: DeltaEvent[] = [];
    for (const item of fetched) {
      const edge = liveRef.current.edge(item.edgeId);
      const previous = run.statements.get(item.edgeId);
      if (!edge || !previous) continue;
      if (
        previous.jwt === item.statement.jwt &&
        previous.valid === item.statement.valid
      )
        continue;
      liveRef.current.refreshStatement(item.edgeId, item.statement);
      events.push({
        kind: "statement_updated",
        entity: edge.target,
        related: edge.source,
        detail: edge.source,
      });
    }
    if (events.length === 0) return;
    emitDeltas(events);
    scheduleFlush();
  };

  const reconcileSubordinates = (parentId: string, dependants: string[]) => {
    const run = updateRunRef.current;
    if (!run) return;
    const children = liveRef.current.graph.edges
      .filter((edge) => sameEntity(edge.source, parentId))
      .map((edge) => edge.target);
    const { added, removed } = membershipDelta(children, dependants);
    const events: DeltaEvent[] = [];
    for (const childId of removed) {
      if (!liveRef.current.hasNode(childId)) continue;
      const stillLinked = liveRef.current.graph.edges.some(
        (edge) =>
          sameEntity(edge.source, parentId) && sameEntity(edge.target, childId),
      );
      if (!stillLinked) continue;
      const pruned = pruneDetached(
        liveRef.current.graph.edges.map((edge) => ({
          id: edge.id,
          source: edge.source,
          target: edge.target,
        })),
        parentId,
        childId,
      );
      if (pruned.dropNodes.length === 0 && pruned.dropEdges.length === 0)
        continue;
      for (const id of pruned.dropNodes) {
        const key = cleanEntityID(id);
        run.epoch.set(key, (run.epoch.get(key) ?? 0) + 1);
        events.push({ kind: "entity_removed", entity: id });
      }
      if (pruned.dropNodes.length === 0) {
        events.push({
          kind: "subordinate_removed",
          entity: childId,
          related: parentId,
        });
      }
      liveRef.current.removeMembers(pruned.dropNodes, pruned.dropEdges);
      const dropped = new Set(pruned.dropNodes.map((id) => cleanEntityID(id)));
      queueRef.current = queueRef.current.filter(
        (id) => !dropped.has(cleanEntityID(id)),
      );
      for (const id of pruned.dropNodes) {
        discoveryOrigins.current.delete(id);
        descendIds.current.delete(cleanEntityID(id));
      }
    }
    const toDiscover: string[] = [];
    for (const childId of added) {
      if (!childId || sameEntity(childId, parentId)) continue;
      if (liveRef.current.hasNode(childId)) {
        const edge = liveRef.current.linkChild(parentId, childId);
        if (edge) {
          events.push({
            kind: "subordinate_added",
            entity: childId,
            related: parentId,
          });
        }
        continue;
      }
      toDiscover.push(childId);
    }
    if (events.length > 0) emitDeltas(events);
    if (toDiscover.length > 0) {
      enqueueDiscovery(toDiscover, { descend: true, originId: parentId });
    }
  };

  const enqueueDiscovery = (
    ids: string[],
    options?: { descend?: boolean; originId?: string; refresh?: boolean },
  ): boolean => {
    if (
      !mayEnqueueDiscovery(memoryBlockedRef.current, memoryUnlockedRef.current)
    ) {
      memoryPausedRef.current = true;
      if (!isModalShowed("memory-pressure-modal"))
        showModal("memory-pressure-modal");
      return false;
    }
    if (options?.descend) {
      for (const id of ids) {
        if (!id) continue;
        descendIds.current.add(cleanEntityID(id));
      }
    }
    const fresh = liveRef.current.admit(ids, { refresh: options?.refresh });
    if (fresh.length > 0) {
      const run = updateRunRef.current;
      if (run) {
        for (const id of fresh) {
          const key = cleanEntityID(id);
          run.epoch.set(key, (run.epoch.get(key) ?? 0) + 1);
        }
      }
      if (options?.originId) {
        for (const id of fresh) {
          discoveryOrigins.current.set(id, {
            originId: options.originId,
            originIsParent: true,
          });
        }
      } else if (!options?.refresh) {
        const menu = menuRef.current as GraphNode | undefined;
        if (menu?.id) {
          const hints = menu.info?.ec.payload?.authority_hints ?? [];
          for (const id of fresh) {
            discoveryOrigins.current.set(id, {
              originId: menu.id,
              originIsParent: !hints.some((hint) => sameEntity(hint, id)),
            });
          }
        }
      }
      queueRef.current.push(...fresh);
      setPumpEpoch((epoch) => epoch + 1);
      publishProgress();
    }
    if (options?.descend) expandDiscovered(ids);
    return true;
  };

  const expandDiscovered = (ids: string[]) => {
    const generation = discoveryGeneration.current;
    const pending: string[] = [];
    for (const id of ids) {
      if (!id || !liveRef.current.hasNode(id)) continue;
      const key = cleanEntityID(id);
      descendIds.current.delete(key);
      if (expandedIntermediates.current.has(key)) continue;
      expandedIntermediates.current.add(key);
      pending.push(id);
    }
    if (pending.length === 0) return;
    void (async () => {
      for (const id of pending) {
        if (discoveryGeneration.current !== generation) return;
        const info = await entityStore.get(id);
        if (discoveryGeneration.current !== generation) return;
        const children = intermediateSubordinates(info);
        if (children.length === 0) {
          if (!info) expandedIntermediates.current.delete(cleanEntityID(id));
          continue;
        }
        const accepted = enqueueDiscovery(children, {
          descend: true,
          originId: id,
        });
        if (!accepted) expandedIntermediates.current.delete(cleanEntityID(id));
      }
    })();
  };

  const onNodesAdd = (entityIds: string[], descend = false) => {
    if (entityIds.length === 0) return;
    if (entityIds.length === 1) {
      enqueueDiscovery(entityIds, { descend });
      return;
    }
    descendDiscoverRef.current = descend;
    setToDiscoverList(entityIds);
    showModal("warning-modal");
  };

  const startInspection = () => {
    inspectionRequest.current += 1;
    return inspectionRequest.current;
  };

  const inspectionStillOpen = (request: number) =>
    request === inspectionRequest.current;

  const inspectionTarget = (search: string) => {
    const params = new URLSearchParams(search);
    const node = params.get("node");
    if (node) return `node:${node}`;
    const edge = params.get("edge");
    if (edge) return `edge:${edge}`;
    return null;
  };

  const sameInspectionTarget = (left: string, right: string) => {
    if (left === right) return true;
    if (left.startsWith("node:") && right.startsWith("node:"))
      return sameEntity(left.slice(5), right.slice(5));
    return false;
  };

  const dismissInspection = () => {
    inspectionRequest.current += 1;
    pendingInspection.current = null;
    const menu = menuRef.current;
    const openTarget = menu
      ? `${isEdge(menu) ? "edge" : "node"}:${menu.id}`
      : null;
    suppressedTarget.current =
      openTarget ?? inspectionTarget(location.search) ?? "";
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("node");
        next.delete("edge");
        return next;
      },
      { replace: true },
    );
  };

  const allowInspection = () => {
    suppressedTarget.current = null;
  };

  const openNodeMenu = (nodeId: string) => {
    const data = liveRef.current.node(nodeId);
    if (!data) return;
    const request = startInspection();
    const target = `node:${nodeId}`;
    pendingInspection.current = target;
    entityStore.hold(nodeId);
    void (async () => {
      // Discovery publishes the node before its configuration is written.
      // Highlight is enabled at that moment, so flush the queued payload first.
      let info = await entityStore.get(nodeId);
      if (!info && inspectionStillOpen(request)) {
        await flushNow();
        info = await entityStore.get(nodeId);
      }
      if (!inspectionStillOpen(request)) return;
      if (pendingInspection.current === target)
        pendingInspection.current = null;
      if (!info) {
        entityStore.release(nodeId);
        return;
      }
      setCurrentContextMenu({ ...data, info } as GraphNode);
      setSidebarVisible(true);
    })();
  };

  const revealFiltered = useCallback((ids: string[]) => {
    const next = ids.map((id) => cleanEntityID(id));
    setFilterReveal((current) => (sameIds(current, next) ? current : next));
  }, []);

  const holdRevealed = (ids: string | string[]) => {
    const incoming = (Array.isArray(ids) ? ids : [ids]).map((id) =>
      cleanEntityID(id),
    );
    if (incoming.length === 0) return;
    const shown = new Set(
      [...pinnedReveal, ...filterReveal].map((id) => cleanEntityID(id)),
    );
    const keep = incoming.filter((id) => shown.has(id));
    if (keep.length === 0) return;
    setPinnedReveal((current) => {
      const have = new Set(current.map((id) => cleanEntityID(id)));
      const added = keep.filter((id) => !have.has(id));
      return added.length === 0 ? current : [...current, ...added];
    });
  };

  const releaseCluster = (parentId: string) => {
    const children = new Set(
      edges
        .filter((edge) => sameEntity(edge.source, parentId))
        .map((edge) => cleanEntityID(edge.target)),
    );
    if (children.size === 0) return;
    setPinnedReveal((current) => {
      const next = current.filter((id) => !children.has(cleanEntityID(id)));
      return next.length === current.length ? current : next;
    });
  };

  const onSelection = (node: string) => {
    const id = cleanEntityID(node);
    allowInspection();
    setHighlighting(true);
    setPinnedReveal((current) =>
      current.some((item) => cleanEntityID(item) === id)
        ? current
        : [...current, id],
    );
    setActives([id]);
    setSelections([id]);
    setSearchParams({ node });
    openNodeMenu(node);
    setTimeout(() => {
      setHighlighting(false);
      setSelections([]);
      setActives([]);
    }, 2000);
  };
  openNodeMenuRef.current = openNodeMenu;

  const loadEdgeStatement = async (edge: GraphEdge) => {
    const cached = await entityStore.getStatement(edge.id);
    if (cached) return cached;
    const parent = await entityStore.get(edge.source);
    if (!parent?.ec) return undefined;
    const statement = await fetchEdgeStatement(parent, edge.target);
    if (!statement) return undefined;
    await entityStore.putGraph({
      nodes: [],
      edges: [{ ...edge, subStatement: statement }],
    });
    if (liveRef.current.paintEdge(edge.id, statementFill(statement))) {
      showGraph();
      scheduleFlush();
    }
    return statement;
  };

  const openEdgeMenu = (edgeId: string) => {
    const data = liveRef.current.edge(edgeId);
    if (!data) return;
    const request = startInspection();
    entityStore.hold(edgeId);
    void loadEdgeStatement(data).then((statement) => {
      if (!inspectionStillOpen(request)) return;
      setCurrentContextMenu(
        statement ? { ...data, subStatement: statement } : data,
      );
      setSidebarVisible(true);
    });
  };
  openEdgeMenuRef.current = openEdgeMenu;

  const toggleNodeSelection = (nodeId: string) => {
    const onlyThis = (current: string[]) =>
      current.length === 1 && current[0] === nodeId ? [] : [nodeId];
    setSelections(onlyThis);
    setActives(onlyThis);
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
    discoveryOrigins.current.clear();
    descendIds.current.clear();
    expandedIntermediates.current.clear();
    pumpGraphRef.current = undefined;
    queueRef.current = [];
    setDiscoveryRun(null);
    setPumpEpoch((epoch) => epoch + 1);
  };
  stopDiscoveryRef.current = () => {
    for (const id of queueRef.current) liveRef.current.forgetQueued(id);
    for (const id of inFlightRef.current) liveRef.current.forgetQueued(id);
    resetDiscovery();
    publishProgress();
  };

  const closeSidebar = () => {
    const menu = menuRef.current;
    if (menu) entityStore.release(menu.id);
    setCurrentContextMenu(undefined);
    setSidebarVisible(false);
    setFilterReveal([]);
    dismissInspection();
  };

  afterRemoveRef.current = (ids: string[]) => {
    const removed = new Set(ids.map((id) => cleanEntityID(id)));
    setSelections((current) => withoutIds(current, removed));
    setActives((current) => withoutIds(current, removed));
    setExpanded((current) => withoutIds(current, removed));
    setPinnedReveal((current) => withoutIds(current, removed));
    setFilterReveal((current) => withoutIds(current, removed));
    queueRef.current = queueRef.current.filter(
      (id) => !removed.has(cleanEntityID(id)),
    );
    for (const id of ids) liveRef.current.forgetQueued(id);
    for (const key of [...discoveryOrigins.current.keys()]) {
      if (removed.has(cleanEntityID(key))) discoveryOrigins.current.delete(key);
    }
    for (const key of [...descendIds.current]) {
      if (removed.has(key)) descendIds.current.delete(key);
    }

    const menu = menuRef.current;
    if (!menu) return;
    const incident =
      removed.has(cleanEntityID(menu.id)) ||
      (isEdge(menu) &&
        (removed.has(cleanEntityID((menu as GraphEdge).source)) ||
          removed.has(cleanEntityID((menu as GraphEdge).target))));
    if (incident) closeSidebar();
  };

  const onRemoveSelected = () => {
    if (selections.length === 0) return;
    onNodesRemove(selections);
  };

  const onRemoveSelectedSubordinates = () => {
    if (selections.length === 0) return;
    onNodesRemove(subordinateClosure(liveRef.current.graph, selections));
  };

  const clearViewport = () => {
    window.clearTimeout(fitTimer.current);
    resetDiscovery();
    entityStore.releaseAll();
    graphGeneration.current += 1;
    if (flushTimer.current !== undefined) {
      window.clearTimeout(flushTimer.current);
      flushTimer.current = undefined;
    }
    liveRef.current.reset();
    graphRef.current = liveRef.current.graph;
    const generation = graphGeneration.current;
    chainRef.current = chainRef.current.then(() => {
      if (graphGeneration.current !== generation) return;
      return entityStore.clearTopology();
    });
    setNodes([]);
    setEdges([]);
    setActives([]);
    setSelections([]);
    setExpanded([]);
    setPinnedReveal([]);
    setFilterReveal([]);
    failedIds.current.clear();
    setFailedTick((tick) => tick + 1);
    setToDiscoverList([]);
    setSidebarVisible(false);
    setCurrentContextMenu(undefined);
    dismissInspection();
    setTc(undefined);
    sessionStorage.removeItem(CURRENT_SESSION_KEY);
    sessionStorage.removeItem("currentSessionName");
    sessionStorage.removeItem(TRUST_ANCHOR_URL_KEY);
    sessionStorage.removeItem(PENDING_ADDITION_KEY);
    viewportRef.current?.reset();
    clearHistory();
    publishProgress();
  };

  useEffect(() => {
    if (location.pathname !== "/graphView") return;
    const target = inspectionTarget(location.search);
    const suppressed = suppressedTarget.current;
    if (suppressed !== null) {
      // Clearing the query is part of closing. Keep the dismissal until the
      // URL names a different entity, or the user opens one.
      if (target === null || sameInspectionTarget(target, suppressed)) return;
      suppressedTarget.current = null;
    }
    if (!target) return;
    if (target.startsWith("node:")) {
      const nodeId = target.slice("node:".length);
      const open = menuRef.current as GraphNode | undefined;
      if (open?.info && sameEntity(open.id, nodeId)) return;
      if (
        pendingInspection.current &&
        sameInspectionTarget(pendingInspection.current, target)
      )
        return;
      openNodeMenuRef.current(nodeId);
      return;
    }
    const edgeId = target.slice("edge:".length);
    const open = menuRef.current as GraphEdge | undefined;
    if (!open || !("source" in open) || open.id !== edgeId)
      openEdgeMenuRef.current(edgeId);
  }, [location, nodes, edges]);

  useEffect(() => {
    if (selections.length < 2) {
      setTc(undefined);
      return;
    }
    let cancelled = false;
    const generation = graphGeneration.current;
    void (async () => {
      const full = await entityStore.hydrate(liveRef.current.graph, selections);
      if (cancelled || graphGeneration.current !== generation) return;
      const wanted = new Set(selections.map((id) => cleanEntityID(id)));
      const nextEdges = await Promise.all(
        full.edges.map(async (edge) => {
          if (
            edge.subStatement ||
            !wanted.has(cleanEntityID(edge.source)) ||
            !wanted.has(cleanEntityID(edge.target))
          ) {
            return edge;
          }
          const statement = await loadEdgeStatement(edge);
          return statement
            ? {
                ...edge,
                subStatement: statement,
                fill: statementFill(statement),
              }
            : edge;
        }),
      );
      if (!cancelled)
        setTc(
          evaluateTrustChain(
            { nodes: full.nodes, edges: nextEdges },
            selections,
          ),
        );
    })();
    return () => {
      cancelled = true;
    };
    // Statements are loaded for the current selection only. Graph growth with
    // an empty selection must not read every payload back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, selections]);

  useEffect(() => {
    const refresh = () => setReloadId((id) => id + 1);
    const onAdd = () => {
      runExclusive(async () => {
        const pending = claimPendingAddition();
        if (!pending) return;
        try {
          const next = await discoverInto(pending, liveRef.current.graph);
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
    // Entities still being discovered belong to the graph being replaced.
    if (reloadId > 0) resetDiscovery();
    const signal = discoveryAbort.current.signal;

    runExclusive(async () => {
      let graph: Graph = { nodes: [], edges: [] };
      let loaded = false;
      let adopted = false;
      try {
        if (cancelled) return;

        const storedView = sessionStorage.getItem(CURRENT_SESSION_KEY);
        if (storedView) {
          let fromImport = false;
          try {
            const parsed = JSON.parse(storedView) as unknown;
            if (isSessionIndexRef(parsed)) {
              graph = await entityStore.loadTopology();
              loaded = graph.nodes.length > 0;
              if (cancelled) return;
              if (loaded) {
                adoptGraph(graph);
                adopted = true;
              }
            } else if (isSessionIndex(parsed)) {
              graph = indexToGraph(parsed);
              loaded = graph.nodes.length > 0;
            } else {
              fromImport = isSessionImportRef(parsed);
              const dump = fromImport
                ? await entityStore.readPendingImport()
                : storedView;
              if (cancelled) return;
              if (!dump) throw new Error("Missing import");
              const imported = await importView(dump, {
                signal,
                onProgress: (done, total) =>
                  setDiscoveryRun({
                    done,
                    total,
                    stop: () => stopDiscoveryRef.current(),
                  }),
              });
              if (!signal.aborted) publishProgress();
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
              if (fromImport) {
                sessionStorage.removeItem(CURRENT_SESSION_KEY);
                void entityStore.clearPendingImport();
              }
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
            graph = await discoverInto(
              pending,
              adopted ? liveRef.current.graph : graph,
            );
            loaded = true;
            adopted = false;
          } catch (error) {
            if (!cancelled) reportRef.current(pending.url, error);
          }
        }

        if (cancelled || !loaded) return;
        if (!adopted) replaceGraph(graph);
        if (refit && liveRef.current.graph.nodes.length > 0) scheduleArrange();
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
    liveRef.current.forgetQueued(discovery);
    activeWorkersRef.current = Math.max(0, activeWorkersRef.current - 1);
    discoveryOrigins.current.delete(discovery);
    descendIds.current.delete(cleanEntityID(discovery));
    setPumpEpoch((epoch) => epoch + 1);
    publishProgress();
  };

  const ensurePumpGraph = (): Promise<Graph> => {
    pumpGraphRef.current = liveRef.current.graph;
    graphRef.current = liveRef.current.graph;
    return Promise.resolve(pumpGraphRef.current);
  };

  const publishDiscovery = (discovery: string, discovered: Graph) => {
    const run = updateRunRef.current;
    const found = discovered.nodes.find((node) =>
      sameEntity(node.id, discovery),
    );
    const already = liveRef.current.hasNode(discovery);

    if (run && already && found?.info) {
      const before = run.baseline.get(cleanEntityID(discovery));
      liveRef.current.refreshNode(found);
      if (before)
        emitDeltas(diffEntity(found.id, before, fingerprintOf(found.info)));
      reconcileSubordinates(found.id, found.info.immDependants ?? []);
      graphRef.current = liveRef.current.graph;
      pumpGraphRef.current = liveRef.current.graph;
      scheduleFlush();
      return;
    }

    const beforeNodes = liveRef.current.graph.nodes.length;
    const beforeEdges = liveRef.current.graph.edges.length;
    liveRef.current.link(
      discovered,
      discovery,
      discoveryOrigins.current.get(discovery),
    );
    graphRef.current = liveRef.current.graph;
    pumpGraphRef.current = liveRef.current.graph;
    if (liveRef.current.graph.nodes.length > beforeNodes)
      arrangePending.current = true;
    if (run) {
      const events: DeltaEvent[] = [];
      for (const node of liveRef.current.graph.nodes.slice(beforeNodes))
        events.push({ kind: "entity_added", entity: node.id });
      for (const edge of liveRef.current.graph.edges.slice(beforeEdges)) {
        events.push({
          kind: "subordinate_added",
          entity: edge.target,
          related: edge.source,
        });
      }
      emitDeltas(events);
    }
    scheduleFlush();
    const key = cleanEntityID(discovery);
    if (!descendIds.current.has(key)) return;
    if (expandedIntermediates.current.has(key)) return;
    const children = intermediateSubordinates(found?.info);
    if (children.length === 0) return;
    expandedIntermediates.current.add(key);
    const accepted = enqueueDiscovery(children, {
      descend: true,
      originId: found?.id ?? discovery,
    });
    if (!accepted) expandedIntermediates.current.delete(key);
  };

  const settleDiscovery = async (discovery: string, generation: number) => {
    if (discoveryGeneration.current !== generation) return;
    const base = pumpGraphRef.current;
    if (!base) {
      await discoveryMerge.current(() => {
        finishDiscovery(discovery, generation);
      });
      return;
    }

    const signal = discoveryAbort.current.signal;
    const captured = updateRunRef.current?.epoch.get(cleanEntityID(discovery));
    try {
      const discovered = await discoverNode(discovery, base, signal);
      let parentInfo: NodeInfo | undefined;
      let targets: { edgeId: string; childId: string }[] = [];
      let closed = false;
      await discoveryMerge.current(() => {
        if (discoveryGeneration.current !== generation) {
          closed = true;
          return;
        }
        const current = updateRunRef.current?.epoch.get(
          cleanEntityID(discovery),
        );
        if (captured !== undefined && current !== captured) {
          finishDiscovery(discovery, generation);
          closed = true;
          return;
        }
        publishDiscovery(discovery, discovered);
        parentInfo = discovered.nodes.find((node) =>
          sameEntity(node.id, discovery),
        )?.info;
        targets = statementTargets(discovery);
      });
      if (closed || discoveryGeneration.current !== generation) return;

      const fetched: { edgeId: string; statement: SubordianteStatement }[] = [];
      if (parentInfo && targets.length > 0 && updateRunRef.current) {
        const info = parentInfo;
        const results = await Promise.all(
          targets.map(async (target) => {
            if (signal.aborted) return undefined;
            try {
              const statement = await fetchEdgeStatement(
                info,
                target.childId,
                signal,
              );
              return statement
                ? { edgeId: target.edgeId, statement }
                : undefined;
            } catch (error) {
              if (isAbortError(error)) throw error;
              return undefined;
            }
          }),
        );
        for (const result of results) {
          if (result) fetched.push(result);
        }
      }

      await discoveryMerge.current(() => {
        if (discoveryGeneration.current !== generation) return;
        const current = updateRunRef.current?.epoch.get(
          cleanEntityID(discovery),
        );
        if (captured !== undefined && current !== captured) {
          finishDiscovery(discovery, generation);
          return;
        }
        applyStatements(fetched);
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
        markFailed(discovery);
        onModalErrorRef.current(
          [`${discovery} - ${error.message}`],
          [loggedFromThrown("discovery", thrown, discovery)],
        );
        finishDiscovery(discovery, generation);
      });
    }
  };

  useEffect(() => {
    if (
      discoveryHeld(
        memoryBlockedRef.current,
        memoryPausedRef.current,
        memoryUnlockedRef.current,
      )
    )
      return;
    if (queueRef.current.length === 0 && activeWorkersRef.current === 0) {
      pumpGraphRef.current = undefined;
      if (updateRunRef.current) finishFederationUpdateRef.current();
      return;
    }

    const room = DISCOVERY_CONCURRENCY - activeWorkersRef.current;
    if (room <= 0 || queueRef.current.length === 0) return;

    const batch: string[] = [];
    while (batch.length < room && queueRef.current.length > 0) {
      const id = queueRef.current.shift();
      if (!id || inFlightRef.current.has(id)) continue;
      inFlightRef.current.add(id);
      batch.push(id);
    }
    if (batch.length === 0) return;
    const generation = discoveryGeneration.current;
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
            markFailed(discovery);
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
  }, [pumpEpoch, memoryGate]);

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
        if (memoryUnlockedRef.current) return;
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

  useEffect(() => {
    if (!memoryUnlocked) return;
    memoryBlockedRef.current = false;
    memoryPausedRef.current = false;
    growthReleased.current = false;
    memoryDialogSettled.current = false;
    setMemoryGate((gate) => gate + 1);
  }, [memoryUnlocked]);

  const revealed = useMemo(() => {
    const ids = new Set<string>();
    for (const id of pinnedReveal) ids.add(cleanEntityID(id));
    for (const id of filterReveal) ids.add(cleanEntityID(id));
    return [...ids];
  }, [pinnedReveal, filterReveal]);

  const applyMove = (command: ViewMove, direction: "undo" | "redo") => {
    const points = new Map<string, ViewPoint>();
    for (const change of command.changes)
      points.set(change.id, direction === "undo" ? change.from : change.to);
    viewportRef.current?.applyPositions(points);
  };

  const restoreRemoval = (command: ViewRemoval) => {
    const points = new Map<string, ViewPoint>();
    for (const position of command.positions)
      points.set(position.id, position.at);
    viewportRef.current?.applyPositions(points);
    const current = liveRef.current.graph;
    const haveNodes = new Set(
      current.nodes.map((node) => cleanEntityID(node.id)),
    );
    const haveEdges = new Set(current.edges.map((edge) => edge.id));
    const nodes = current.nodes.slice();
    const edges = current.edges.slice();
    for (const node of command.nodes) {
      if (!haveNodes.has(cleanEntityID(node.id))) nodes.push(node);
    }
    for (const edge of command.edges) {
      if (!haveEdges.has(edge.id)) edges.push(edge);
    }
    liveRef.current.diff({ nodes, edges });
    showGraph();
    scheduleFlush();
  };

  const replayRemoval = (command: ViewRemoval) => {
    if (command.nodes.length > 0) {
      dropNodes(command.nodes.map((node) => node.id));
      return;
    }
    if (command.edges.length === 0) return;
    const drop = new Set(command.edges.map((edge) => edge.id));
    updateGraph({
      nodes: liveRef.current.graph.nodes,
      edges: liveRef.current.graph.edges.filter((edge) => !drop.has(edge.id)),
    });
  };

  const applyCommand = (command: ViewCommand, direction: "undo" | "redo") => {
    if (command.kind === "move") {
      applyMove(command, direction);
      return;
    }
    if (direction === "undo") restoreRemoval(command);
    else replayRemoval(command);
  };

  const undo = () => {
    const step = undoHistory(viewHistoryRef.current);
    if (!step) return;
    commitHistory(step.history);
    applyCommand(step.command, "undo");
  };

  const redo = () => {
    const step = redoHistory(viewHistoryRef.current);
    if (!step) return;
    commitHistory(step.history);
    applyCommand(step.command, "redo");
  };
  undoRef.current = undo;
  redoRef.current = redo;

  const onViewCommit = (changes: ViewMoveChange[]) => {
    if (changes.length === 0) return;
    commitHistory(
      pushViewCommand(viewHistoryRef.current, { kind: "move", changes }),
    );
  };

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
    layoutNodes: (kind: LayoutKind) =>
      viewportRef.current?.arrangeLayout(kind, gapRef.current),
    resetArrangement: () => {
      viewportRef.current?.resetArrangement();
      scheduleArrange(true);
    },
    centerView: () => viewportRef.current?.center(),
    engine,
    setEngine: (next: ViewEngineId) => {
      localStorage.setItem("view-engine", next);
      setEngineState(next);
      if (next !== engine) clearHistory();
    },
    expanded,
    revealed,
    toggleExpanded: (id: string) => {
      const closing = expanded.includes(id);
      setExpanded((current) =>
        current.includes(id)
          ? current.filter((item) => item !== id)
          : [...current, id],
      );
      if (closing) releaseCluster(id);
    },
    revealFiltered,
    holdRevealed,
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
      memoryBlockClose.current = true;
      memoryDialogSettled.current = true;
      memoryBlockedRef.current = true;
      memoryPausedRef.current = true;
      setMemoryUnlocked(false);
      stopDiscoveryRef.current();
      entityStore.releaseUnpinned();
    },
    resumeMemoryUse: () => {
      memoryBlockedRef.current = false;
      memoryPausedRef.current = false;
      growthReleased.current = false;
      setMemoryGate((gate) => gate + 1);
    },
    consumeMemoryBlock: () => {
      const blocking = memoryBlockClose.current;
      memoryBlockClose.current = false;
      return blocking;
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
      enqueueDiscovery(toDiscoverList, {
        descend: descendDiscoverRef.current,
      });
      descendDiscoverRef.current = false;
      setToDiscoverList([]);
    },
    dismissDiscoverList: () => {
      descendDiscoverRef.current = false;
      setToDiscoverList([]);
    },
    exportGraph: (staticExport: boolean) => {
      if (!staticExport) {
        downloadJsonFile(exportView(liveRef.current.graph, false));
        return;
      }
      void entityStore.hydrate(liveRef.current.graph).then((full) => {
        try {
          downloadJsonFile(exportView(full, true));
        } finally {
          entityStore.releaseUnpinned();
        }
      });
    },
    saveNamedSession: (name: string) => {
      const stored = `session-${name}`;
      sessionStorage.setItem("currentSessionName", stored);
      saveSession(stored);
    },
    addEntity: (entityID: string) => {
      void discoverNode(entityID, liveRef.current.graph)
        .then((discovered) => {
          liveRef.current.link(discovered, entityID, undefined);
          arrangePending.current = true;
          showGraph();
          scheduleFlush();
        })
        .catch((e) =>
          onModalError(
            [`${entityID} - ${e.message}`],
            [loggedFromThrown("discovery", e, entityID)],
          ),
        );
    },
    isValidUrl,
    openNodeMenu: (nodeId: string) => {
      allowInspection();
      setSearchParams({ node: nodeId });
      openNodeMenu(nodeId);
    },
    openEdgeMenu: (edgeId: string) => {
      allowInspection();
      setSearchParams({ edge: edgeId });
      openEdgeMenu(edgeId);
    },
    toggleNodeSelection,
    clearSelection,
    onClearViewport,
    onRemoveSelected,
    onRemoveSelectedSubordinates,
    clearViewport,
    updating,
    onUpdateFederation: () => {
      if (updateRunRef.current || updateStarting.current) return;
      if (queueRef.current.length > 0 || inFlightRef.current.size > 0) return;
      const nodes = liveRef.current.graph.nodes;
      if (nodes.length === 0) return;
      updateStarting.current = true;
      setUpdating(true);
      const edges = liveRef.current.graph.edges.slice();
      const ids = nodes.map((node) => node.id);
      const generation = discoveryGeneration.current;
      void (async () => {
        try {
          const baseline = new Map<string, EntityFingerprint>();
          const chunk = 25;
          for (let offset = 0; offset < ids.length; offset += chunk) {
            const slice = ids.slice(offset, offset + chunk);
            const infos = await Promise.all(
              slice.map(async (id) => ({
                id,
                info: await entityStore.get(id),
              })),
            );
            for (const item of infos) {
              if (!item.info) continue;
              baseline.set(cleanEntityID(item.id), fingerprintOf(item.info));
            }
          }
          const statements = new Map<
            string,
            { jwt?: string; valid?: boolean }
          >();
          for (let offset = 0; offset < edges.length; offset += chunk) {
            const slice = edges.slice(offset, offset + chunk);
            const stored = await Promise.all(
              slice.map(async (edge) => ({
                id: edge.id,
                statement: await entityStore.getStatement(edge.id),
              })),
            );
            for (const item of stored) {
              statements.set(item.id, {
                jwt: item.statement?.jwt,
                valid: item.statement?.valid,
              });
            }
          }
          if (
            discoveryGeneration.current !== generation ||
            queueRef.current.length > 0 ||
            inFlightRef.current.size > 0
          ) {
            setUpdating(false);
            return;
          }
          updateRunRef.current = {
            epoch: new Map(),
            baseline,
            statements,
            tally: emptyTally(),
          };
          const accepted = enqueueDiscovery(ids, { refresh: true });
          if (
            !accepted ||
            (queueRef.current.length === 0 && inFlightRef.current.size === 0)
          ) {
            if (!accepted) {
              updateRunRef.current = null;
              setUpdating(false);
            } else finishFederationUpdate();
          }
        } catch (error) {
          updateRunRef.current = null;
          setUpdating(false);
          onModalErrorRef.current(undefined, [
            loggedFromThrown("discovery", error),
          ]);
        } finally {
          updateStarting.current = false;
        }
      })();
    },
    canUndo: canUndoHistory(viewHistory),
    canRedo: canRedoHistory(viewHistory),
    undo,
    redo,
    onViewCommit,
  };

  return (
    <GraphSessionContext.Provider value={value}>
      {children}
    </GraphSessionContext.Provider>
  );
};
