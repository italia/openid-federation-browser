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
  ViewMoveChange,
  ViewNode,
  ViewPoint,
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

type CameraShot = {
  px: number;
  py: number;
  pz: number;
  tx: number;
  ty: number;
  tz: number;
};

type CameraControlsLike = {
  camera?: { position: { x: number; y: number; z: number } };
  getTarget?: (target: { x: number; y: number; z: number }) => unknown;
  setLookAt?: (
    px: number,
    py: number,
    pz: number,
    tx: number,
    ty: number,
    tz: number,
    enableTransition?: boolean,
  ) => unknown;
};

// Reagraph treats z = 0 as missing (`position.z || 1`) and the force layout
// gives every node its own depth. Spacing in screen pixels and writing each
// node back onto its own depth makes the next click a different move.
const PLANE_Z = 1;
const MESH_RADIUS = 7;

const captureCamera = (canvas: GraphCanvasRef | null): CameraShot | null => {
  const controls = canvas?.getControls() as CameraControlsLike | undefined;
  const position = controls?.camera?.position;
  if (!position || typeof controls.getTarget !== "function") return null;
  const target = { x: 0, y: 0, z: 0 };
  controls.getTarget(target);
  return {
    px: position.x,
    py: position.y,
    pz: position.z,
    tx: target.x,
    ty: target.y,
    tz: target.z,
  };
};

const restoreCamera = (
  canvas: GraphCanvasRef | null,
  shot: CameraShot | null,
) => {
  if (!shot) return;
  const controls = canvas?.getControls() as CameraControlsLike | undefined;
  controls?.setLookAt?.(
    shot.px,
    shot.py,
    shot.pz,
    shot.tx,
    shot.ty,
    shot.tz,
    false,
  );
};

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

const copyPoint = (at: ViewPoint, z: number): ViewPoint => ({
  x: at.x,
  y: at.y,
  z,
});

const diffPositions = (
  frame: SceneFrame | undefined,
  before: ReadonlyMap<string, ViewPoint>,
  after: ReadonlyMap<string, ViewPoint>,
): ViewMoveChange[] => {
  const changes: ViewMoveChange[] = [];
  for (const [id, to] of after) {
    const from = before.get(id);
    if (!from) continue;
    const fromZ = from.z ?? PLANE_Z;
    const toZ = to.z ?? PLANE_Z;
    const fromScreen = frame
      ? nodeScreen(frame, { x: from.x, y: from.y, z: fromZ, r: 1 })
      : undefined;
    const toScreen = frame
      ? nodeScreen(frame, { x: to.x, y: to.y, z: toZ, r: 1 })
      : undefined;
    const world = Math.hypot(to.x - from.x, to.y - from.y);
    const screen =
      fromScreen && toScreen
        ? Math.hypot(toScreen.x - fromScreen.x, toScreen.y - fromScreen.y)
        : world;
    // The camera read can miss a drag that the world coordinates already show.
    if (screen < 0.5 && world < 1) continue;
    changes.push({
      id,
      from: copyPoint(from, fromZ),
      to: copyPoint(to, toZ),
    });
  }
  return changes;
};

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
    onViewCommit?: (changes: ViewMoveChange[]) => void;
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
    onViewCommit,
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
  const resetBaseline = useRef<Map<string, ViewPoint> | null>(null);
  const dragBefore = useRef<Map<string, ViewPoint> | null>(null);
  const onViewCommitRef = useRef(onViewCommit);
  onViewCommitRef.current = onViewCommit;
  // False while a commit is waiting for the scene to catch up, so a stale
  // render cannot write the previous coordinates back over the pin.
  const acceptLive = useRef(true);
  const fitAfterPlace = useRef(false);
  const [placedEpoch, setPlacedEpoch] = useState(0);
  // Reagraph only rebuilds meshes from getNodePosition when its node list
  // changes. After a drag the layout effect skips that rebuild, so a new
  // array is what makes undo and redo reach the canvas.
  const layoutNodes = useMemo(
    () => (placedEpoch === 0 ? nodes : nodes.map((node) => ({ ...node }))),
    [nodes, placedEpoch],
  );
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
                const siblings = edge
                  ? edgesRef.current.filter(
                      (item) => item.source === edge.source,
                    )
                  : [];
                const index = edge
                  ? Math.max(
                      siblings.findIndex((item) => item.target === id),
                      0,
                    )
                  : placed.current.size;
                const offset = spiralPoint(index, MESH_RADIUS * 2 + 8);
                at = parent
                  ? {
                      x: parent.x + offset.x,
                      y: parent.y + offset.y,
                      z: PLANE_Z,
                    }
                  : { x: offset.x, y: offset.y, z: PLANE_Z };
                placed.current.set(id, at);
              }
              return { x: at.x, y: at.y, z: at.z || PLANE_Z };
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

  useEffect(() => {
    const shot = cameraShot.current;
    if (!shot) return;
    cameraShot.current = null;
    const timer = window.setTimeout(() => {
      restoreCamera(canvasRef.current, shot);
    }, 40);
    return () => window.clearTimeout(timer);
  }, [epoch]);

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
    const next = {
      x,
      y,
      z: Number.isFinite(z) ? z : PLANE_Z,
      r: r > 0 ? r : (previous?.r ?? MESH_RADIUS),
    };
    const pinned = placed.current.get(id);
    const caughtUp =
      !!pinned &&
      Math.hypot(pinned.x - x, pinned.y - y) < 0.05 &&
      Math.abs((pinned.z || PLANE_Z) - next.z) < 0.05;
    livePositions.current.set(id, next);
    if (pinned && !acceptLive.current) {
      if (caughtUp) acceptLive.current = true;
      return;
    }
    if (pinned && !caughtUp) placed.current.set(id, { x, y, z: next.z });
  };

  const cameraShot = useRef<CameraShot | null>(null);

  const publishPositions = (
    next: Map<string, { x: number; y: number; z: number }>,
    fit: boolean,
  ) => {
    acceptLive.current = false;
    placed.current = next;
    for (const [id, at] of next) {
      const previous = livePositions.current.get(id);
      livePositions.current.set(id, {
        x: at.x,
        y: at.y,
        z: at.z,
        r: previous?.r ?? MESH_RADIUS,
      });
    }
    fitAfterPlace.current = fit;
    // Reagraph keeps the drop in its WebGL store. Remounting with the pin
    // already set is what makes undo and redo move the meshes.
    cameraShot.current = captureCamera(canvasRef.current);
    setPlacedEpoch((value) => value + 1);
    setEpoch((value) => value + 1);
  };

  const shotOf = (
    source: ReadonlyMap<string, { x: number; y: number; z?: number }>,
  ): Map<string, ViewPoint> => {
    const shot = new Map<string, ViewPoint>();
    for (const [id, at] of source)
      shot.set(id, { x: at.x, y: at.y, z: at.z || PLANE_Z });
    return shot;
  };

  const snapshotPositions = (): Map<string, ViewPoint> => {
    const source =
      placed.current.size > 0 ? placed.current : livePositions.current;
    return shotOf(source);
  };

  const liveShot = (): Map<string, ViewPoint> => shotOf(livePositions.current);

  const emitMove = (
    before: ReadonlyMap<string, ViewPoint>,
    after: ReadonlyMap<string, ViewPoint>,
  ) => {
    const canvas = canvasRef.current;
    const frame = canvas ? sceneFrame(canvas) : undefined;
    const changes = diffPositions(frame, before, after);
    if (changes.length > 0) onViewCommitRef.current?.(changes);
  };

  // The last pointer move is painted after pointerup, so the history entry
  // waits until that frame has copied the drop into the live positions.
  const commitDragRef = useRef<(before: Map<string, ViewPoint>) => void>(
    () => undefined,
  );
  commitDragRef.current = (before) => {
    emitMove(before, liveShot());
  };

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let frame = 0;
    let up: ((event: PointerEvent) => void) | null = null;
    const stop = () => {
      if (!up) return;
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      up = null;
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      stop();
      window.cancelAnimationFrame(frame);
      const before = new Map<string, ViewPoint>();
      for (const [id, at] of livePositions.current)
        before.set(id, { x: at.x, y: at.y, z: at.z || PLANE_Z });
      dragBefore.current = before;
      up = () => {
        stop();
        const start = dragBefore.current;
        dragBefore.current = null;
        if (!start) return;
        const baseline = resetBaseline.current;
        if (baseline) {
          resetBaseline.current = null;
          emitMove(baseline, start);
        }
        frame = window.requestAnimationFrame(() => {
          frame = window.requestAnimationFrame(() => {
            commitDragRef.current(start);
          });
        });
      };
      window.addEventListener("pointerup", up, true);
      window.addEventListener("pointercancel", up, true);
    };
    element.addEventListener("pointerdown", down, true);
    return () => {
      stop();
      window.cancelAnimationFrame(frame);
      element.removeEventListener("pointerdown", down, true);
    };
  }, []);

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
        const center = nodeScreen(frame, at);
        if (!center) return;
        // Radius as it will look once the node sits on the shared plane,
        // so the gap we ask for is the gap the next click will measure.
        const radius = nodeScreen(frame, {
          x: 0,
          y: 0,
          z: PLANE_Z,
          r: at.r > 0 ? at.r : MESH_RADIUS,
        });
        points.push({
          id,
          x: center.x,
          y: center.y,
          r: Math.max(radius?.r ?? center.r, 1),
        });
      }
      return points;
    };

    const whenPlotted = (
      run: (
        frame: SceneFrame,
        points: { id: string; x: number; y: number; r: number }[],
      ) => void,
    ) => {
      const attempt = (left: number) => {
        const canvas = canvasRef.current;
        const scene = canvas ? sceneFrame(canvas) : undefined;
        const points = scene ? scenePoints(scene) : undefined;
        if (scene && points && points.length > 0) {
          run(scene, points);
          return;
        }
        if (left <= 0) return;
        window.clearTimeout(later.current);
        later.current = window.setTimeout(() => attempt(left - 1), 100);
      };
      attempt(15);
    };

    const commitScenePoints = (
      frame: SceneFrame,
      before: { id: string; x: number; y: number }[],
      after: { id: string; x: number; y: number }[],
    ) => {
      let moved = 0;
      for (let index = 0; index < after.length; index += 1) {
        const from = before.at(index);
        const to = after.at(index);
        if (!from || !to) continue;
        moved = Math.max(moved, Math.hypot(to.x - from.x, to.y - from.y));
      }
      if (moved < 0.5) return;
      const next = new Map(placed.current);
      for (const point of after) {
        const world = screenToPlane(
          frame.camera,
          point.x,
          point.y,
          frame.width,
          frame.height,
          PLANE_Z,
        );
        if (!world) return;
        next.set(point.id, { x: world.x, y: world.y, z: PLANE_Z });
      }
      publishPositions(next, false);
    };

    const tracked = (
      frame: SceneFrame,
      points: { id: string; x: number; y: number; r: number }[],
      next: { id: string; x: number; y: number }[],
      record: boolean,
    ) => {
      const baseline = resetBaseline.current;
      resetBaseline.current = null;
      const before = baseline ?? snapshotPositions();
      commitScenePoints(frame, points, next);
      if (record || baseline) emitMove(before, snapshotPositions());
    };

    return {
      arrange(gapPx: number, record = true) {
        whenPlotted((frame, points) => {
          tracked(frame, points, separatePoints(points, gapPx), record);
        });
      },
      shrink(gapPx: number) {
        whenPlotted((frame, points) => {
          const baseline = resetBaseline.current;
          resetBaseline.current = null;
          if (baseline) emitMove(baseline, snapshotPositions());
          const before = snapshotPositions();
          commitScenePoints(frame, points, shrinkPoints(points, gapPx));
          emitMove(before, snapshotPositions());
        });
      },
      arrangeLayout(kind: LayoutKind, gapPx: number) {
        whenPlotted((frame) => {
          const screenRadius = (worldR: number) => {
            const screen = nodeScreen(frame, {
              x: 0,
              y: 0,
              z: PLANE_Z,
              r: worldR,
            });
            return Math.max(screen?.r ?? 8, 1);
          };
          const laid = layoutPoints(
            nodesRef.current.map((node) => ({
              id: node.id,
              r: screenRadius(
                livePositions.current.get(node.id)?.r || MESH_RADIUS,
              ),
            })),
            edgesRef.current,
            kind,
            gapPx,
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
            const world = screenToPlane(
              frame.camera,
              point.x - cx + frame.width / 2,
              point.y - cy + frame.height / 2,
              frame.width,
              frame.height,
              PLANE_Z,
            );
            if (!world) return;
            next.set(point.id, { x: world.x, y: world.y, z: PLANE_Z });
          }
          const baseline = resetBaseline.current;
          resetBaseline.current = null;
          if (baseline) emitMove(baseline, snapshotPositions());
          const before = snapshotPositions();
          publishPositions(next, false);
          emitMove(before, snapshotPositions());
        });
      },
      resetArrangement() {
        const shot = snapshotPositions();
        resetBaseline.current = shot.size > 0 ? shot : null;
        window.clearTimeout(later.current);
        placed.current = new Map();
        livePositions.current = new Map();
        fitAfterPlace.current = false;
        acceptLive.current = true;
        setPlacedEpoch(0);
        setEpoch((value) => value + 1);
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
      capturePositions() {
        return snapshotPositions();
      },
      applyPositions(points) {
        const next = new Map<string, { x: number; y: number; z: number }>();
        for (const [id, at] of livePositions.current)
          next.set(id, { x: at.x, y: at.y, z: at.z || PLANE_Z });
        for (const [id, at] of placed.current)
          next.set(id, { x: at.x, y: at.y, z: at.z || PLANE_Z });
        for (const [id, at] of points)
          next.set(id, {
            x: at.x,
            y: at.y,
            z: at.z ?? next.get(id)?.z ?? PLANE_Z,
          });
        publishPositions(next, false);
      },
    };
  });

  return (
    <div
      ref={root}
      data-testid="graph-canvas"
      data-view-epoch={epoch}
      data-placed-epoch={placedEpoch}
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
          nodes={layoutNodes}
          edges={edges}
          selections={selections}
          actives={actives}
          labelType="auto"
          layoutType={placedEpoch === 0 ? "forceDirected2d" : "custom"}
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
