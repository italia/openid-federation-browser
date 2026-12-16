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
} from "../../lib/graph-view/arrange";
import { LOGO_BUDGET } from "../../lib/graph-view/budget";
import {
  GraphViewportHandle,
  LayoutKind,
  ViewEdge,
  ViewNode,
} from "../../lib/graph-view/types";
import { WebglLost } from "./WebglLost";

type SceneControls = {
  camera?: { position: { z: number }; fov: number };
  distance?: number;
};

// The canvas ref is set before the inner WebGL renderer creates its graph.
// getGraph() and getControls() are undefined until that mount finishes.
function sceneScale(canvas: GraphCanvasRef) {
  const graph = canvas.getGraph();
  if (!graph || graph.order === 0) return;
  const controls = canvas.getControls() as SceneControls | undefined;
  if (!controls) return;
  const element = document.querySelector(
    '[data-testid="graph-canvas"] canvas',
  ) as HTMLCanvasElement | null;
  const height = element?.clientHeight || 800;
  const camera = controls.camera;
  const z = controls.distance || camera?.position.z || 1000;
  const fov = ((camera?.fov || 10) * Math.PI) / 180;
  return {
    graph,
    worldPerPixel: (2 * z * Math.tan(fov / 2)) / height,
  };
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
  const later = useRef<number | undefined>(undefined);
  const nodesRef = useRef(nodes);
  const edgesRef = useRef(edges);
  nodesRef.current = nodes;
  edgesRef.current = edges;
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState(false);
  const placed = useRef(new Map<string, { x: number; y: number }>());
  const [placedEpoch, setPlacedEpoch] = useState(0);
  const layoutOverrides = useMemo(
    () =>
      placedEpoch === 0
        ? undefined
        : {
            getNodePosition: (id: string) => {
              const at = placed.current.get(id);
              return at ? { x: at.x, y: at.y, z: 0 } : { x: 0, y: 0, z: 0 };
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
    if (placedEpoch === 0) return;
    window.clearTimeout(later.current);
    later.current = window.setTimeout(() => {
      canvasRef.current?.fitNodesInView();
    }, 80);
  }, [placedEpoch]);

  useImperativeHandle(ref, () => {
    const whenSceneReady = (
      run: (scene: NonNullable<ReturnType<typeof sceneScale>>) => void,
    ) => {
      const attempt = (left: number) => {
        const canvas = canvasRef.current;
        const scene = canvas ? sceneScale(canvas) : undefined;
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

    return {
      arrange(gapPx: number) {
        whenSceneReady(({ graph, worldPerPixel }) => {
          const points = graph.mapNodes((id) => {
            const attrs = graph.getNodeAttributes(id) as {
              x?: number;
              y?: number;
            };
            return {
              id,
              x: (attrs.x || 0) / worldPerPixel,
              y: (attrs.y || 0) / worldPerPixel,
              r: 8,
            };
          });
          if (points.length === 0) return;
          const separated = separatePoints(points, gapPx);
          for (const point of separated) {
            graph.mergeNodeAttributes(point.id, {
              x: point.x * worldPerPixel,
              y: point.y * worldPerPixel,
              fx: point.x * worldPerPixel,
              fy: point.y * worldPerPixel,
            });
          }
        });
      },
      shrink(gapPx: number) {
        whenSceneReady(({ graph, worldPerPixel }) => {
          const points = graph.mapNodes((id) => {
            const attrs = graph.getNodeAttributes(id) as {
              x?: number;
              y?: number;
            };
            return {
              id,
              x: (attrs.x || 0) / worldPerPixel,
              y: (attrs.y || 0) / worldPerPixel,
              r: 8,
            };
          });
          if (points.length === 0) return;
          const shrunk = shrinkPoints(points, gapPx);
          for (const point of shrunk) {
            graph.mergeNodeAttributes(point.id, {
              x: point.x * worldPerPixel,
              y: point.y * worldPerPixel,
              fx: point.x * worldPerPixel,
              fy: point.y * worldPerPixel,
            });
          }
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
          const next = new Map<string, { x: number; y: number }>();
          for (const point of laid) {
            // Layout y grows downward. This scene's y grows upward.
            const x = point.x - cx;
            const y = -(point.y - cy);
            next.set(point.id, { x, y });
            if (!graph.hasNode(point.id)) continue;
            graph.mergeNodeAttributes(point.id, { x, y, fx: x, fy: y });
          }
          placed.current = next;
          setPlacedEpoch((value) => value + 1);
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
          onNodeClick={(node) => onNodeClick(node.id)}
          onNodeDoubleClick={(node) => onNodeDoubleClick(node.id)}
          onCanvasClick={onCanvasClick}
          lassoType="node"
          onLassoEnd={onLassoEnd}
          draggable
          onNodeContextMenu={(node) => onNodeContextMenu(node.id)}
          onEdgeContextMenu={(edge) => {
            if (edge) onEdgeContextMenu(edge.id);
          }}
          renderNode={({ node, ...rest }) =>
            logoIds.has(node.id) && (node as ViewNode).icon ? (
              <SphereWithIcon
                {...rest}
                node={node}
                image={(node as ViewNode).icon || ""}
              />
            ) : (
              <Sphere {...rest} node={node} />
            )
          }
        />
      )}
    </div>
  );
});
