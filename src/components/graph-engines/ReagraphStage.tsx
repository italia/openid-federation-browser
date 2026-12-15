import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { GraphCanvas, GraphCanvasRef, Sphere, SphereWithIcon } from "reagraph";
import { separatePoints, shrinkPoints } from "../../lib/graph-view/arrange";
import { LOGO_BUDGET } from "../../lib/graph-view/budget";
import {
  GraphViewportHandle,
  ViewEdge,
  ViewNode,
} from "../../lib/graph-view/types";
import { WebglLost } from "./WebglLost";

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
  const [epoch, setEpoch] = useState(0);
  const [lost, setLost] = useState(false);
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

  useImperativeHandle(ref, () => ({
    arrange(gapPx: number) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const graph = canvas.getGraph();
      const controls = canvas.getControls() as {
        camera?: { position: { z: number }; fov: number };
        distance?: number;
      };
      const element = document.querySelector(
        '[data-testid="graph-canvas"] canvas',
      ) as HTMLCanvasElement | null;
      const height = element?.clientHeight || 800;
      const camera = controls.camera;
      const z = controls.distance || camera?.position.z || 1000;
      const fov = ((camera?.fov || 10) * Math.PI) / 180;
      const worldPerPixel = (2 * z * Math.tan(fov / 2)) / height;
      const points = graph.mapNodes((id) => {
        const attrs = graph.getNodeAttributes(id) as { x?: number; y?: number };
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
    },
    shrink(gapPx: number) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const graph = canvas.getGraph();
      const controls = canvas.getControls() as {
        camera?: { position: { z: number }; fov: number };
        distance?: number;
      };
      const element = document.querySelector(
        '[data-testid="graph-canvas"] canvas',
      ) as HTMLCanvasElement | null;
      const height = element?.clientHeight || 800;
      const camera = controls.camera;
      const z = controls.distance || camera?.position.z || 1000;
      const fov = ((camera?.fov || 10) * Math.PI) / 180;
      const worldPerPixel = (2 * z * Math.tan(fov / 2)) / height;
      const points = graph.mapNodes((id) => {
        const attrs = graph.getNodeAttributes(id) as { x?: number; y?: number };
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
    },
    center() {
      const canvas = canvasRef.current;
      if (!canvas || canvas.getGraph().order === 0) return;
      canvas.fitNodesInView();
    },
    exportImage() {
      return canvasRef.current?.exportCanvas();
    },
    reset() {
      canvasRef.current?.resetControls(true);
    },
  }));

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
