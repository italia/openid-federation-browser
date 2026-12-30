import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import Graph from "graphology";
import Sigma from "sigma";
import {
  layoutPoints,
  separatePoints,
  shrinkPoints,
  spiralPoint,
} from "../../lib/graph-view/arrange";
import { MAX_PIXEL_RATIO } from "../../lib/graph-view/budget";
import {
  GraphViewportHandle,
  LayoutKind,
  ViewEdge,
  ViewMoveChange,
  ViewNode,
  ViewPoint,
} from "../../lib/graph-view/types";
import { LogoBadges } from "./LogoBadges";
import { WebglLost } from "./WebglLost";

// A full-resolution backing store on a hidpi display is several times the CSS
// canvas. Chrome aborts the GPU path with SIGTRAP when that allocation fails.
const capPixelRatio = (renderer: Sigma) => {
  const resize = renderer.resize.bind(renderer);
  const capped: Sigma["resize"] = (force) => {
    const native = window.devicePixelRatio || 1;
    const cap = Math.min(native, MAX_PIXEL_RATIO);
    let restore: (() => void) | undefined;
    if (cap < native) {
      try {
        const own = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
        Object.defineProperty(window, "devicePixelRatio", {
          configurable: true,
          get: () => cap,
        });
        restore = () => {
          if (own) Object.defineProperty(window, "devicePixelRatio", own);
          else Reflect.deleteProperty(window, "devicePixelRatio");
        };
      } catch {
        restore = undefined;
      }
    }
    try {
      return resize(force);
    } finally {
      restore?.();
    }
  };
  renderer.resize = capped;
  capped(true);
};

const place = (index: number, count: number) => {
  const angle = (2 * Math.PI * index) / Math.max(count, 1);
  const radius = 12 + count * 2;
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
};

/** Where a node lands the first time it is added: beside its parent, or on the opening circle. */
const seedPosition = (
  id: string,
  index: number,
  count: number,
  edges: { source: string; target: string }[],
  known: Map<string, { x: number; y: number }>,
  toViewport: (point: { x: number; y: number }) => { x: number; y: number },
  toGraph: (point: { x: number; y: number }) => { x: number; y: number },
) => {
  const edge = edges.find((item) => item.target === id);
  if (edge) {
    const parent = known.get(edge.source);
    if (parent) {
      const siblings = edges.filter((item) => item.source === edge.source);
      const siblingIndex = Math.max(
        siblings.findIndex((item) => item.target === id),
        0,
      );
      const offset = spiralPoint(siblingIndex, 28);
      const at = toViewport(parent);
      const next = toGraph({ x: at.x + offset.x, y: at.y + offset.y });
      if (Number.isFinite(next.x) && Number.isFinite(next.y)) return next;
    }
  }
  return place(index, count);
};

// Sigma refits the whole graph to the node bounding box on every render.
// Dragging a node outward grows that box, so the same pointer movement
// becomes a larger jump the farther the node is from the center.
const lockScale = (renderer: Sigma) => {
  if (renderer.getCustomBBox() || renderer.getGraph().order === 0) return;
  const box = renderer.getBBox();
  const span = Math.max(box.x[1] - box.x[0], box.y[1] - box.y[0]);
  if (!Number.isFinite(span)) return;
  renderer.setCustomBBox({
    x: [box.x[0], box.x[1]],
    y: [box.y[0], box.y[1]],
  });
};

export const SigmaStage = forwardRef<
  GraphViewportHandle,
  {
    nodes: ViewNode[];
    edges: ViewEdge[];
    selections: string[];
    logosVisible: boolean;
    onNodeClick: (id: string) => void;
    onNodeDoubleClick: (id: string) => boolean;
    onCanvasClick: () => void;
    onNodeContextMenu: (id: string) => void;
    onEdgeContextMenu: (id: string) => void;
    onLassoEnd: (ids: string[]) => void;
    onViewCommit?: (changes: ViewMoveChange[]) => void;
  }
>(function SigmaStage(
  {
    nodes,
    edges,
    selections,
    logosVisible,
    onNodeClick,
    onNodeDoubleClick,
    onCanvasClick,
    onNodeContextMenu,
    onEdgeContextMenu,
    onLassoEnd,
    onViewCommit,
  },
  ref,
) {
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const graphRef = useRef<Graph | null>(null);
  const sigmaRef = useRef<Sigma | null>(null);
  const positions = useRef(new Map<string, { x: number; y: number }>());
  const resetBaseline = useRef<Map<string, ViewPoint> | null>(null);
  const dragBefore = useRef<Map<string, ViewPoint> | null>(null);
  const onViewCommitRef = useRef(onViewCommit);
  onViewCommitRef.current = onViewCommit;
  const pendingLock = useRef(false);
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState(false);
  const selectionsRef = useRef(selections);
  selectionsRef.current = selections;
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;
  const handlers = useRef({
    onNodeClick,
    onNodeDoubleClick,
    onCanvasClick,
    onNodeContextMenu,
    onEdgeContextMenu,
    onLassoEnd,
  });
  handlers.current = {
    onNodeClick,
    onNodeDoubleClick,
    onCanvasClick,
    onNodeContextMenu,
    onEdgeContextMenu,
    onLassoEnd,
  };

  const fitView = () => {
    const renderer = sigmaRef.current;
    const graph = graphRef.current;
    if (!renderer || !graph || graph.order === 0) return;
    const { width, height } = renderer.getDimensions();
    if (width < 2 || height < 2) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let maxRadius = 1;
    graph.forEachNode((id) => {
      const attrs = graph.getNodeAttributes(id) as {
        x: number;
        y: number;
        size?: number;
      };
      const at = renderer.graphToFramedGraph(attrs);
      if (at.x < minX) minX = at.x;
      if (at.x > maxX) maxX = at.x;
      if (at.y < minY) minY = at.y;
      if (at.y > maxY) maxY = at.y;
      const radius = renderer.scaleSize(Number(attrs.size) || 8);
      if (radius > maxRadius) maxRadius = radius;
    });
    const span = Math.max(maxX - minX, maxY - minY);
    const ratioNow = renderer.getCamera().ratio || 1;
    // Node radius follows 1/sqrt(camera ratio). Solve for the ratio that
    // draws the largest disc at about a third of the shorter side, so a
    // lone entity shows its edge with white space around it.
    const targetDiameter = Math.min(width, height) * 0.3;
    const discRatio = ratioNow * Math.pow((2 * maxRadius) / targetDiameter, 2);
    const spreadRatio = span > 1e-4 ? span * 1.35 : 0;
    const ratio = Math.min(Math.max(spreadRatio, discRatio, 0.05), 80);
    if (!Number.isFinite(ratio)) return;
    void renderer.getCamera().animate({
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      ratio,
      angle: 0,
    });
  };

  const copyPositions = (): Map<string, ViewPoint> => {
    const shot = new Map<string, ViewPoint>();
    positions.current.forEach((at, id) => shot.set(id, { x: at.x, y: at.y }));
    return shot;
  };

  const emitMove = (
    before: ReadonlyMap<string, ViewPoint>,
    after: ReadonlyMap<string, ViewPoint>,
  ) => {
    const renderer = sigmaRef.current;
    if (!renderer) return;
    const changes: ViewMoveChange[] = [];
    for (const [id, to] of after) {
      const from = before.get(id);
      if (!from) continue;
      const origin = renderer.graphToViewport(from);
      const next = renderer.graphToViewport(to);
      if (Math.hypot(next.x - origin.x, next.y - origin.y) < 0.5) continue;
      changes.push({
        id,
        from: { x: from.x, y: from.y },
        to: { x: to.x, y: to.y },
      });
    }
    if (changes.length > 0) onViewCommitRef.current?.(changes);
  };
  const emitMoveRef = useRef(emitMove);
  emitMoveRef.current = emitMove;

  const flushBaseline = () => {
    const baseline = resetBaseline.current;
    if (!baseline) return;
    resetBaseline.current = null;
    emitMove(baseline, copyPositions());
  };

  useImperativeHandle(ref, () => ({
    arrange(gapPx: number, record = true) {
      const renderer = sigmaRef.current;
      const graph = graphRef.current;
      if (!renderer || !graph || graph.order === 0) return;
      const baseline = resetBaseline.current;
      resetBaseline.current = null;
      const before = baseline ?? copyPositions();
      const current = graph.mapNodes((id) => {
        const at = renderer.graphToViewport(
          graph.getNodeAttributes(id) as { x: number; y: number },
        );
        return { id, x: at.x, y: at.y, r: 8 };
      });
      const separated = separatePoints(current, gapPx);
      for (const point of separated) {
        const next = renderer.viewportToGraph(point);
        graph.setNodeAttribute(point.id, "x", next.x);
        graph.setNodeAttribute(point.id, "y", next.y);
        positions.current.set(point.id, next);
      }
      if (record || baseline) emitMove(before, copyPositions());
      const { width, height } = renderer.getDimensions();
      const xs = separated.map((point) => point.x);
      const ys = separated.map((point) => point.y);
      const fits =
        Math.max(...xs) - Math.min(...xs) <= width &&
        Math.max(...ys) - Math.min(...ys) <= height;
      if (!fits) return;
      const center = renderer.graphToFramedGraph(
        renderer.viewportToGraph({
          x: xs.reduce((sum, value) => sum + value, 0) / xs.length,
          y: ys.reduce((sum, value) => sum + value, 0) / ys.length,
        }),
      );
      void renderer.getCamera().animate({ x: center.x, y: center.y });
    },
    shrink(gapPx: number) {
      const renderer = sigmaRef.current;
      const graph = graphRef.current;
      if (!renderer || !graph || graph.order === 0) return;
      flushBaseline();
      const before = copyPositions();
      const current = graph.mapNodes((id) => {
        const at = renderer.graphToViewport(
          graph.getNodeAttributes(id) as { x: number; y: number },
        );
        return { id, x: at.x, y: at.y, r: 8 };
      });
      const shrunk = shrinkPoints(current, gapPx);
      for (const point of shrunk) {
        const next = renderer.viewportToGraph(point);
        graph.setNodeAttribute(point.id, "x", next.x);
        graph.setNodeAttribute(point.id, "y", next.y);
        positions.current.set(point.id, next);
      }
      renderer.refresh();
      emitMove(before, copyPositions());
    },
    arrangeLayout(kind: LayoutKind, gapPx: number) {
      const renderer = sigmaRef.current;
      const graph = graphRef.current;
      if (!renderer || !graph || graph.order === 0) return;
      const laid = layoutPoints(
        nodesRef.current.map((node) => {
          const size = graph.hasNode(node.id)
            ? Number(graph.getNodeAttribute(node.id, "size")) || 8
            : node.collapsedChildren
              ? 14
              : 8;
          return { id: node.id, r: renderer.scaleSize(size) };
        }),
        edgesRef.current,
        kind,
        gapPx,
      );
      if (laid.length === 0) return;
      flushBaseline();
      const before = copyPositions();
      const { width, height } = renderer.getDimensions();
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const point of laid) {
        if (point.x < minX) minX = point.x;
        if (point.x > maxX) maxX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.y > maxY) maxY = point.y;
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      for (const point of laid) {
        if (!graph.hasNode(point.id)) continue;
        const next = renderer.viewportToGraph({
          x: point.x - cx + width / 2,
          y: point.y - cy + height / 2,
        });
        graph.setNodeAttribute(point.id, "x", next.x);
        graph.setNodeAttribute(point.id, "y", next.y);
        positions.current.set(point.id, next);
      }
      renderer.refresh();
      emitMove(before, copyPositions());
      const xs = laid.map((point) => point.x - cx + width / 2);
      const ys = laid.map((point) => point.y - cy + height / 2);
      const fits =
        Math.max(...xs) - Math.min(...xs) <= width &&
        Math.max(...ys) - Math.min(...ys) <= height;
      if (!fits || width < 2 || height < 2) return;
      const center = renderer.graphToFramedGraph(
        renderer.viewportToGraph({
          x: width / 2,
          y: height / 2,
        }),
      );
      void renderer.getCamera().animate({ x: center.x, y: center.y });
    },
    center() {
      fitView();
    },
    exportImage() {
      const canvas = host.current?.querySelector("canvas");
      if (!canvas) return undefined;
      try {
        return canvas.toDataURL("image/png");
      } catch {
        return undefined;
      }
    },
    resetArrangement() {
      const renderer = sigmaRef.current;
      const graph = graphRef.current;
      if (!renderer || !graph || graph.order === 0) return;
      const shot = copyPositions();
      resetBaseline.current = shot.size > 0 ? shot : null;
      positions.current.clear();
      renderer.setCustomBBox(null);
      const list = nodesRef.current;
      list.forEach((node, index) => {
        if (!graph.hasNode(node.id)) return;
        const at = seedPosition(
          node.id,
          index,
          list.length,
          edgesRef.current,
          positions.current,
          (point) => renderer.graphToViewport(point),
          (point) => renderer.viewportToGraph(point),
        );
        graph.setNodeAttribute(node.id, "x", at.x);
        graph.setNodeAttribute(node.id, "y", at.y);
        positions.current.set(node.id, at);
      });
      pendingLock.current = graph.order > 0;
      renderer.refresh();
    },
    reset() {
      const renderer = sigmaRef.current;
      if (!renderer) return;
      pendingLock.current = false;
      renderer.setCustomBBox(null);
      void renderer.getCamera().animate({ x: 0.5, y: 0.5, ratio: 1, angle: 0 });
    },
    capturePositions() {
      return copyPositions();
    },
    applyPositions(points) {
      const graph = graphRef.current;
      const renderer = sigmaRef.current;
      for (const [id, at] of points) {
        positions.current.set(id, { x: at.x, y: at.y });
        if (graph?.hasNode(id)) {
          graph.setNodeAttribute(id, "x", at.x);
          graph.setNodeAttribute(id, "y", at.y);
        }
      }
      renderer?.refresh();
    },
  }));

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const graph = new Graph();
    const renderer = new Sigma(graph, element, {
      settings: {
        // Sizes here are pixels. The default reads them as graph units, so
        // nodes placed close together would cover the whole canvas.
        itemSizesReference: "screen",
        labelRenderedSizeThreshold: 10,
        hideEdgesOnMove: true,
        hideLabelsOnMove: true,
        enableNodeDrag: true,
        allowInvalidContainer: true,
        getDraggedNodes: (draggedNode) => {
          const selected = selectionsRef.current.filter((id) =>
            graph.hasNode(id),
          );
          return selected.includes(draggedNode) ? selected : [draggedNode];
        },
      },
    });
    capPixelRatio(renderer);
    graphRef.current = graph;
    sigmaRef.current = renderer;
    let dead = false;
    let alive = true;
    const stopRenderer = () => {
      if (dead) return;
      dead = true;
      try {
        renderer.kill();
      } catch {
        // The context is already gone. Dropping the instance is enough.
      }
      graphRef.current = null;
      sigmaRef.current = null;
    };
    renderer.on("webglContextLost", () => {
      while (element.firstChild) element.removeChild(element.firstChild);
      window.setTimeout(() => {
        stopRenderer();
        if (alive) setLost(true);
      }, 0);
    });

    renderer.on("nodeDragStart", () => {
      const shot = new Map<string, ViewPoint>();
      graph.forEachNode((id) => {
        const at = graph.getNodeAttributes(id) as { x: number; y: number };
        shot.set(id, { x: at.x, y: at.y });
      });
      dragBefore.current = shot;
    });
    renderer.on("nodeDragEnd", ({ allDraggedNodes }) => {
      const beforeDrag = dragBefore.current;
      dragBefore.current = null;
      const baseline = resetBaseline.current;
      if (baseline && beforeDrag) {
        resetBaseline.current = null;
        emitMoveRef.current(baseline, beforeDrag);
      }
      const before = new Map<string, ViewPoint>();
      const after = new Map<string, ViewPoint>();
      for (const id of allDraggedNodes) {
        if (!graph.hasNode(id)) continue;
        const at = graph.getNodeAttributes(id) as { x: number; y: number };
        const next = { x: at.x, y: at.y };
        const from = beforeDrag?.get(id);
        positions.current.set(id, next);
        if (!from) continue;
        before.set(id, { x: from.x, y: from.y });
        after.set(id, next);
      }
      emitMoveRef.current(before, after);
    });
    renderer.on("clickNode", ({ node }) => handlers.current.onNodeClick(node));
    renderer.on("doubleClickNode", ({ node, preventSigmaDefault }) => {
      if (handlers.current.onNodeDoubleClick(node)) preventSigmaDefault();
    });
    renderer.on("clickStage", () => handlers.current.onCanvasClick());
    renderer.on("rightClickNode", ({ node, preventSigmaDefault }) => {
      preventSigmaDefault();
      handlers.current.onNodeContextMenu(node);
    });
    renderer.on("rightClickEdge", ({ edge, preventSigmaDefault }) => {
      preventSigmaDefault();
      const id = graph.getEdgeAttribute(edge, "id") as string | undefined;
      handlers.current.onEdgeContextMenu(id || edge);
    });

    const box = document.createElement("div");
    box.style.position = "absolute";
    box.style.border = "1px solid #06c";
    box.style.background = "rgba(0, 102, 204, 0.15)";
    box.style.pointerEvents = "none";
    box.style.display = "none";
    box.style.zIndex = "2";
    frame.current?.appendChild(box);

    let origin: { x: number; y: number } | undefined;
    const localPoint = (event: PointerEvent) => {
      const rect = element.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const paintBox = (at: { x: number; y: number }) => {
      if (!origin) return;
      const left = Math.min(origin.x, at.x);
      const top = Math.min(origin.y, at.y);
      box.style.display = "block";
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${Math.abs(at.x - origin.x)}px`;
      box.style.height = `${Math.abs(at.y - origin.y)}px`;
    };
    const down = (event: PointerEvent) => {
      if (!event.shiftKey || event.button !== 0) return;
      const at = localPoint(event);
      const onNode = graph.someNode((id) => {
        const pos = renderer.graphToViewport(
          graph.getNodeAttributes(id) as { x: number; y: number },
        );
        const size = Number(graph.getNodeAttribute(id, "size")) || 8;
        return Math.hypot(pos.x - at.x, pos.y - at.y) <= size + 4;
      });
      if (onNode) return;
      event.preventDefault();
      event.stopPropagation();
      origin = at;
      element.setPointerCapture(event.pointerId);
      paintBox(origin);
    };
    const move = (event: PointerEvent) => {
      if (!origin) return;
      event.preventDefault();
      event.stopPropagation();
      paintBox(localPoint(event));
    };
    const up = (event: PointerEvent) => {
      if (!origin) return;
      event.preventDefault();
      event.stopPropagation();
      const at = localPoint(event);
      const x0 = Math.min(origin.x, at.x);
      const y0 = Math.min(origin.y, at.y);
      const x1 = Math.max(origin.x, at.x);
      const y1 = Math.max(origin.y, at.y);
      origin = undefined;
      box.style.display = "none";
      if (element.hasPointerCapture(event.pointerId))
        element.releasePointerCapture(event.pointerId);
      if (x1 - x0 < 3 && y1 - y0 < 3) return;
      const picked = graph
        .mapNodes((id) => {
          const atNode = renderer.graphToViewport(
            graph.getNodeAttributes(id) as { x: number; y: number },
          );
          return { id, ...atNode };
        })
        .filter(
          (node) =>
            node.x >= x0 && node.x <= x1 && node.y >= y0 && node.y <= y1,
        )
        .map((node) => node.id);
      if (picked.length > 0) handlers.current.onLassoEnd(picked);
    };
    element.addEventListener("pointerdown", down, true);
    element.addEventListener("pointermove", move, true);
    element.addEventListener("pointerup", up, true);
    element.addEventListener("pointercancel", up, true);

    const crop = () => {
      const { width, height } = renderer.getDimensions();
      const margin = 80;
      graph.forEachNode((id) => {
        const at = renderer.graphToViewport(
          graph.getNodeAttributes(id) as { x: number; y: number },
        );
        const outside =
          at.x < -margin ||
          at.y < -margin ||
          at.x > width + margin ||
          at.y > height + margin;
        if (graph.getNodeAttribute(id, "hidden") !== outside)
          graph.setNodeAttribute(id, "hidden", outside);
      });
    };
    renderer.getCamera().on("updated", crop);
    renderer.on("afterRender", () => {
      if (!pendingLock.current) return;
      lockScale(renderer);
      if (renderer.getCustomBBox()) pendingLock.current = false;
    });

    return () => {
      alive = false;
      element.removeEventListener("pointerdown", down, true);
      element.removeEventListener("pointermove", move, true);
      element.removeEventListener("pointerup", up, true);
      element.removeEventListener("pointercancel", up, true);
      box.remove();
      stopRenderer();
    };
  }, [epoch]);

  useEffect(() => {
    const graph = graphRef.current;
    const renderer = sigmaRef.current;
    if (!graph || !renderer) return;
    const seen = new Set(nodes.map((node) => node.id));
    for (const id of graph.nodes()) {
      if (seen.has(id)) continue;
      graph.dropNode(id);
      positions.current.delete(id);
    }
    for (const node of nodes) {
      if (!graph.hasNode(node.id)) continue;
      const current = graph.getNodeAttributes(node.id) as {
        x: number;
        y: number;
      };
      positions.current.set(node.id, { x: current.x, y: current.y });
      const selected = selections.includes(node.id);
      graph.mergeNodeAttributes(node.id, {
        size: node.collapsedChildren ? 14 : selected ? 11 : 8,
        color: selected ? "#0059b3" : node.fill,
        label: node.label,
        highlighted: selected,
      });
    }
    nodes.forEach((node, index) => {
      if (graph.hasNode(node.id)) return;
      const known = positions.current.get(node.id);
      const at =
        known ||
        seedPosition(
          node.id,
          index,
          nodes.length,
          edges,
          positions.current,
          (point) => renderer.graphToViewport(point),
          (point) => renderer.viewportToGraph(point),
        );
      positions.current.set(node.id, at);
      const selected = selections.includes(node.id);
      graph.addNode(node.id, {
        size: node.collapsedChildren ? 14 : selected ? 11 : 8,
        color: selected ? "#0059b3" : node.fill,
        label: node.label,
        highlighted: selected,
        x: at.x,
        y: at.y,
        hidden: false,
      });
    });
    const edgeIds = new Set(edges.map((edge) => edge.id));
    graph.forEachEdge((id) => {
      if (!edgeIds.has(graph.getEdgeAttribute(id, "id") as string))
        graph.dropEdge(id);
    });
    for (const edge of edges) {
      if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue;
      const existing = graph.findEdge(
        (id) => graph.getEdgeAttribute(id, "id") === edge.id,
      );
      if (existing) continue;
      graph.addEdge(edge.source, edge.target, {
        id: edge.id,
        color: edge.fill || "#c6c6c6",
        size: 1,
      });
    }
    pendingLock.current = graph.order > 0 && !renderer.getCustomBBox();
    renderer.refresh();
  }, [nodes, edges, selections, epoch]);

  return (
    <div
      ref={frame}
      data-testid="graph-canvas"
      style={{ position: "absolute", inset: 0 }}
    >
      {lost ? (
        <WebglLost
          onReload={() => {
            setLost(false);
            setEpoch((value) => value + 1);
          }}
        />
      ) : (
        <div ref={host} style={{ position: "absolute", inset: 0 }} />
      )}
      {logosVisible && !lost && (
        <LogoBadges
          nodes={nodes}
          project={(id) => {
            const renderer = sigmaRef.current;
            const graph = graphRef.current;
            if (!renderer || !graph || !graph.hasNode(id)) return null;
            return renderer.graphToViewport(
              graph.getNodeAttributes(id) as { x: number; y: number },
            );
          }}
        />
      )}
    </div>
  );
});
