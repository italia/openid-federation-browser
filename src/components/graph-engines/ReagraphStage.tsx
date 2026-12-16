import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { GraphCanvas, GraphCanvasRef, Sphere, SphereWithIcon } from "reagraph";
import {
  layoutPoints,
  separatePoints,
  shrinkPoints,
  spiralPoint,
} from "../../lib/graph-view/arrange";
import { LOGO_BUDGET } from "../../lib/graph-view/budget";
import { pickClickedNode } from "../../lib/graph-view/pickNode";
import {
  GraphViewportHandle,
  LayoutKind,
  ViewEdge,
  ViewNode,
} from "../../lib/graph-view/types";
import { WebglLost } from "./WebglLost";

type Mat4 = { elements: ArrayLike<number> };

type SceneCamera = {
  projectionMatrix?: Mat4;
  projectionMatrixInverse?: Mat4;
  matrixWorld?: Mat4;
  matrixWorldInverse?: Mat4;
};

type SceneFrame = {
  graph: ReturnType<GraphCanvasRef["getGraph"]>;
  camera: SceneCamera;
  width: number;
  height: number;
};

type HeldPosition = { x: number; y: number; z: number; r: number };

type NodeClick = {
  nativeEvent?: Event & { clientX?: number; clientY?: number };
};

const applyMat4 = (
  m: ArrayLike<number>,
  x: number,
  y: number,
  z: number,
  w: number,
) => ({
  x: m[0] * x + m[4] * y + m[8] * z + m[12] * w,
  y: m[1] * x + m[5] * y + m[9] * z + m[13] * w,
  z: m[2] * x + m[6] * y + m[10] * z + m[14] * w,
  w: m[3] * x + m[7] * y + m[11] * z + m[15] * w,
});

const projectWorld = (camera: SceneCamera, x: number, y: number, z: number) => {
  const viewMatrix = camera.matrixWorldInverse?.elements;
  const projection = camera.projectionMatrix?.elements;
  if (!viewMatrix || !projection) return;
  const view = applyMat4(viewMatrix, x, y, z, 1);
  const clip = applyMat4(projection, view.x, view.y, view.z, view.w);
  if (!clip.w) return;
  return { x: clip.x / clip.w, y: clip.y / clip.w };
};

const nodeScreen = (frame: SceneFrame, at: HeldPosition) => {
  const center = projectWorld(frame.camera, at.x, at.y, at.z);
  const edge = projectWorld(frame.camera, at.x + at.r, at.y, at.z);
  if (!center || !edge) return;
  const x = (center.x * 0.5 + 0.5) * frame.width;
  const y = (1 - (center.y * 0.5 + 0.5)) * frame.height;
  const ex = (edge.x * 0.5 + 0.5) * frame.width;
  const ey = (1 - (edge.y * 0.5 + 0.5)) * frame.height;
  return { x, y, r: Math.max(Math.hypot(ex - x, ey - y), 1) };
};

const screenToPlane = (
  camera: SceneCamera,
  px: number,
  py: number,
  width: number,
  height: number,
  planeZ: number,
) => {
  const inverseProjection = camera.projectionMatrixInverse?.elements;
  const worldMatrix = camera.matrixWorld?.elements;
  if (!inverseProjection || !worldMatrix) return;
  const ndcX = (px / width) * 2 - 1;
  const ndcY = (1 - py / height) * 2 - 1;
  const lift = (ndcZ: number) => {
    const eye = applyMat4(inverseProjection, ndcX, ndcY, ndcZ, 1);
    if (!eye.w) return;
    return applyMat4(
      worldMatrix,
      eye.x / eye.w,
      eye.y / eye.w,
      eye.z / eye.w,
      1,
    );
  };
  const near = lift(-1);
  const far = lift(1);
  if (!near || !far) return;
  const dz = far.z - near.z;
  if (Math.abs(dz) < 1e-8) return;
  const t = (planeZ - near.z) / dz;
  return {
    x: near.x + t * (far.x - near.x),
    y: near.y + t * (far.y - near.y),
  };
};

// The canvas ref is set before the inner WebGL renderer creates its graph.
// getGraph() and getControls() are undefined until that mount finishes.
function sceneFrame(canvas: GraphCanvasRef): SceneFrame | undefined {
  const graph = canvas.getGraph();
  if (!graph || graph.order === 0) return;
  const controls = canvas.getControls() as { camera?: SceneCamera } | undefined;
  const camera = controls?.camera;
  if (
    !camera?.projectionMatrix ||
    !camera.projectionMatrixInverse ||
    !camera.matrixWorld ||
    !camera.matrixWorldInverse
  )
    return;
  const element = document.querySelector(
    '[data-testid="graph-canvas"] canvas',
  ) as HTMLCanvasElement | null;
  const width = element?.clientWidth ?? 0;
  const height = element?.clientHeight ?? 0;
  if (width < 2 || height < 2) return;
  return { graph, camera, width, height };
}

export const ReagraphStage = forwardRef<
  GraphViewportHandle,
  {
    nodes: ViewNode[];
    edges: ViewEdge[];
    selections: string[];
    actives: string[];
    logosVisible: boolean;
    onNodeClick: (id: string) => void;
    onNodeDoubleClick: (id: string) => boolean;
    onCanvasClick: () => void;
    onNodeContextMenu: (id: string) => void;
    onEdgeContextMenu: (id: string) => void;
    onLassoEnd: (ids: string[]) => void;
  }
>(function ReagraphStage(
  {
    nodes,
    edges,
    selections,
    actives,
    logosVisible,
    onNodeClick,
    onNodeDoubleClick,
    onCanvasClick,
    onNodeContextMenu,
    onEdgeContextMenu,
    onLassoEnd,
  },
  ref,
) {
  const canvasRef = useRef<GraphCanvasRef | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const onNodeClickRef = useRef(onNodeClick);
  onNodeClickRef.current = onNodeClick;
  const clickGesture = useRef<{
    native: Event;
    ids: string[];
    x: number;
    y: number;
  } | null>(null);
  const later = useRef<number | undefined>(undefined);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState(false);
  const placed = useRef(new Map<string, { x: number; y: number; z: number }>());
  const livePositions = useRef(new Map<string, HeldPosition>());
  const fitAfterPlace = useRef(false);
  const [placedEpoch, setPlacedEpoch] = useState(0);
  const layoutOverrides = useMemo(
    () =>
      placedEpoch === 0
        ? undefined
        : {
            getNodePosition: (id: string) => {
              let at = placed.current.get(id);
              if (!at) {
                const edge = edgesRef.current.find(
                  (item) => item.target === id,
                );
                const parent = edge
                  ? placed.current.get(edge.source)
                  : undefined;
                if (edge && parent) {
                  const siblings = edgesRef.current.filter(
                    (item) => item.source === edge.source,
                  );
                  const index = Math.max(
                    siblings.findIndex((item) => item.target === id),
                    0,
                  );
                  const offset = spiralPoint(index, 18);
                  at = {
                    x: parent.x + offset.x,
                    y: parent.y + offset.y,
                    z: parent.z || 1,
                  };
                  placed.current.set(id, at);
                }
              }
              return at ? { x: at.x, y: at.y, z: at.z || 1 } : undefined;
            },
          },
    [placedEpoch],
  );
  const logoIds = useMemo(() => {
    const ids = new Set<string>();
    if (!logosVisible) return ids;
    for (const node of nodes) {
      if (!node.icon) continue;
      ids.add(node.id);
      if (ids.size >= LOGO_BUDGET) break;
    }
    return ids;
  }, [logosVisible, nodes]);

  useEffect(() => {
    if (lost) return;
    const canvas = root.current?.querySelector("canvas");
    if (!canvas) return;
    const onLost = () => setLost(true);
    canvas.addEventListener("webglcontextlost", onLost);
    return () => canvas.removeEventListener("webglcontextlost", onLost);
  }, [lost, epoch, nodes]);

  useEffect(() => () => window.clearTimeout(later.current), []);

  useEffect(() => {
    if (placedEpoch === 0 || !fitAfterPlace.current) return;
    fitAfterPlace.current = false;
    window.clearTimeout(later.current);
    later.current = window.setTimeout(() => {
      canvasRef.current?.fitNodesInView();
    }, 80);
  }, [placedEpoch]);

  const finishClick = (native: Event) => {
    const current = clickGesture.current;
    if (!current || current.native !== native) return;
    const canvas = canvasRef.current;
    const frame = canvas ? sceneFrame(canvas) : undefined;
    const rect = root.current?.querySelector("canvas")?.getBoundingClientRect();
    const disks = new Map<string, { x: number; y: number; r: number }>();
    if (frame) {
      for (const [id, at] of livePositions.current) {
        const screen = nodeScreen(frame, at);
        if (screen) disks.set(id, screen);
      }
    }
    const picked =
      frame && rect
        ? pickClickedNode(
            current.ids,
            disks,
            current.x - rect.left,
            current.y - rect.top,
          )
        : current.ids[0];
    if (picked) onNodeClickRef.current(picked);
  };

  const rememberPosition = (
    id: string,
    x: number,
    y: number,
    z: number,
    r: number,
  ) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const previous = livePositions.current.get(id);
    livePositions.current.set(id, {
      x,
      y,
      z: Number.isFinite(z) ? z : 1,
      r: r > 0 ? r : (previous?.r ?? 7),
    });
  };

  const publishPositions = (
    next: Map<string, { x: number; y: number; z: number }>,
    fit: boolean,
  ) => {
    placed.current = next;
    for (const [id, at] of next) {
      const previous = livePositions.current.get(id);
      livePositions.current.set(id, {
        x: at.x,
        y: at.y,
        z: at.z,
        r: previous?.r ?? 7,
      });
    }
    fitAfterPlace.current = fit;
    setPlacedEpoch((value) => value + 1);
  };

  useImperativeHandle(ref, () => {
    const whenSceneReady = (run: (scene: SceneFrame) => void) => {
      const attempt = (left: number) => {
        const canvas = canvasRef.current;
        const scene = canvas ? sceneFrame(canvas) : undefined;
        if (scene) {
          run(scene);
          return;
        }
        if (left <= 0) return;
        window.clearTimeout(later.current);
        later.current = window.setTimeout(() => attempt(left - 1), 100);
      };
      attempt(10);
    };

    const scenePoints = (frame: SceneFrame) => {
      const ids = frame.graph.nodes();
      if (ids.length === 0) return;
      const points = [];
      for (const id of ids) {
        const at = livePositions.current.get(id);
        if (!at) return;
        const screen = nodeScreen(frame, at);
        if (!screen) return;
        points.push({ id, ...screen });
      }
      return points;
    };

    const commitScenePoints = (
      frame: SceneFrame,
      points: { id: string; x: number; y: number }[],
      fit: boolean,
    ) => {
      const next = new Map(placed.current);
      for (const point of points) {
        const current = livePositions.current.get(point.id);
        const z = current?.z ?? 1;
        const world = screenToPlane(
          frame.camera,
          point.x,
          point.y,
          frame.width,
          frame.height,
          z,
        );
        if (!world) return;
        next.set(point.id, { x: world.x, y: world.y, z });
        if (!frame.graph.hasNode(point.id)) continue;
        frame.graph.mergeNodeAttributes(point.id, {
          x: world.x,
          y: world.y,
          fx: world.x,
          fy: world.y,
        });
      }
      // The force layout ignores graphology x/y. The scene reads this map.
      publishPositions(next, fit);
    };

    return {
      arrange(gapPx: number) {
        whenSceneReady((frame) => {
          const points = scenePoints(frame);
          if (!points || points.length === 0) return;
          commitScenePoints(frame, separatePoints(points, gapPx), false);
        });
      },
      shrink(gapPx: number) {
        whenSceneReady((frame) => {
          const points = scenePoints(frame);
          if (!points || points.length === 0) return;
          commitScenePoints(frame, shrinkPoints(points, gapPx), false);
        });
      },
      arrangeLayout(kind: LayoutKind, gapPx: number) {
        whenSceneReady(({ graph }) => {
          const meshRadius = 7;
          const laid = layoutPoints(
            nodesRef.current.map((node) => ({
              id: node.id,
              // Sphere scale in this scene, not the pixel radius used by sigma.
              r: node.collapsedChildren ? 14 : meshRadius,
            })),
            edgesRef.current,
            kind,
            gapPx * (meshRadius / 8),
          );
          if (laid.length === 0) return;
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
          const next = new Map<string, { x: number; y: number; z: number }>();
          for (const point of laid) {
            // Layout y grows downward. This scene's y grows upward.
            const x = point.x - cx;
            const y = -(point.y - cy);
            next.set(point.id, { x, y, z: 1 });
            if (!graph.hasNode(point.id)) continue;
            graph.mergeNodeAttributes(point.id, { x, y, fx: x, fy: y });
          }
          publishPositions(next, true);
        });
      },
      center() {
        whenSceneReady(() => {
          canvasRef.current?.fitNodesInView();
        });
      },
      exportImage() {
        return canvasRef.current?.exportCanvas();
      },
      reset() {
        canvasRef.current?.resetControls(true);
      },
    };
  });

  return (
    <div
      ref={root}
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
        <GraphCanvas
          key={epoch}
          ref={canvasRef}
          nodes={nodes}
          edges={edges}
          selections={selections}
          actives={actives}
          labelType="auto"
          layoutOverrides={
            layoutOverrides as unknown as React.ComponentProps<
              typeof GraphCanvas
            >["layoutOverrides"]
          }
          onNodeClick={(node, _state, event) => {
            const native = (event as NodeClick | undefined)?.nativeEvent;
            if (
              !native ||
              typeof native.clientX !== "number" ||
              typeof native.clientY !== "number"
            ) {
              onNodeClick(node.id);
              return;
            }
            const gesture = clickGesture.current;
            if (!gesture || gesture.native !== native) {
              clickGesture.current = {
                native,
                ids: [node.id],
                x: native.clientX,
                y: native.clientY,
              };
              queueMicrotask(() => finishClick(native));
              return;
            }
            if (!gesture.ids.includes(node.id)) gesture.ids.push(node.id);
          }}
          onNodeDoubleClick={(node) => onNodeDoubleClick(node.id)}
          onCanvasClick={onCanvasClick}
          lassoType="node"
          onLassoEnd={onLassoEnd}
          draggable
          onNodeContextMenu={(node) => onNodeContextMenu(node.id)}
          onEdgeContextMenu={(edge) => {
            if (edge) onEdgeContextMenu(edge.id);
          }}
          renderNode={({ node, size, ...rest }) => {
            const position = (
              node as { position?: { x?: number; y?: number; z?: number } }
            ).position;
            if (
              typeof position?.x === "number" &&
              typeof position.y === "number"
            )
              rememberPosition(
                node.id,
                position.x,
                position.y,
                typeof position.z === "number" ? position.z : 1,
                typeof size === "number" ? size : 7,
              );
            return logoIds.has(node.id) && (node as ViewNode).icon ? (
              <SphereWithIcon
                {...rest}
                size={size}
                node={node}
                image={(node as ViewNode).icon || ""}
              />
            ) : (
              <Sphere {...rest} size={size} node={node} />
            );
          }}
        />
      )}
    </div>
  );
});
