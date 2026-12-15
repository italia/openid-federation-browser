import React, { useEffect, useRef } from "react";
import { LOGO_BUDGET } from "../../lib/graph-view/budget";
import { defaultNodeIcon } from "../../lib/graph-view/defaultIcon";
import { ViewNode } from "../../lib/graph-view/types";

type Placed = {
  id: string;
  icon: string;
  x: number;
  y: number;
  distance: number;
  fallback: boolean;
};

const badgeStyle =
  "position:absolute;width:20px;height:20px;border-radius:50%;object-fit:cover;pointer-events:none;visibility:hidden;";

export const LogoBadges = ({
  nodes,
  project,
}: {
  nodes: ViewNode[];
  project: (id: string) => { x: number; y: number } | null;
}) => {
  const layer = useRef<HTMLDivElement>(null);
  const nodesRef = useRef(nodes);
  const projectRef = useRef(project);
  nodesRef.current = nodes;
  projectRef.current = project;

  useEffect(() => {
    const host = layer.current;
    if (!host) return;
    let running = true;
    let frame = 0;
    const failed = new Set<string>();
    const images = new Map<string, HTMLImageElement>();
    const fallbackIcon = defaultNodeIcon();

    const paint = () => {
      const width = host.clientWidth;
      const height = host.clientHeight;
      const originX = width / 2;
      const originY = height / 2;
      const inView = new Map<string, Placed>();
      for (const node of nodesRef.current) {
        if (!node.icon || failed.has(node.icon)) continue;
        const at = projectRef.current(node.id);
        if (!at) continue;
        if (
          at.x < -24 ||
          at.y < -24 ||
          at.x > width + 24 ||
          at.y > height + 24
        ) {
          continue;
        }
        const dx = at.x - originX;
        const dy = at.y - originY;
        inView.set(node.id, {
          id: node.id,
          icon: node.icon,
          x: at.x,
          y: at.y,
          distance: dx * dx + dy * dy,
          fallback: node.icon === fallbackIcon,
        });
      }

      for (const [id, img] of images) {
        if (inView.has(id)) continue;
        img.remove();
        images.delete(id);
      }

      if (images.size > LOGO_BUDGET) {
        const farthest = [...images.keys()]
          .map((id) => inView.get(id))
          .filter((item): item is Placed => item !== undefined)
          .sort((a, b) => b.distance - a.distance);
        for (const item of farthest) {
          if (images.size <= LOGO_BUDGET) break;
          images.get(item.id)?.remove();
          images.delete(item.id);
        }
      }

      const room = LOGO_BUDGET - images.size;
      if (room > 0) {
        const fresh = [...inView.values()]
          .filter((item) => !images.has(item.id))
          .sort(
            (a, b) =>
              Number(a.fallback) - Number(b.fallback) ||
              a.distance - b.distance,
          );
        for (const item of fresh.slice(0, room)) {
          const img = document.createElement("img");
          img.alt = "";
          img.draggable = false;
          img.decoding = "async";
          img.dataset.icon = item.icon;
          img.style.cssText = badgeStyle;
          img.addEventListener("load", () => {
            img.style.visibility = "visible";
          });
          img.addEventListener("error", () => {
            failed.add(item.icon);
            img.remove();
            images.delete(item.id);
          });
          img.src = item.icon;
          images.set(item.id, img);
          host.appendChild(img);
        }
      }

      for (const [id, img] of images) {
        const at = inView.get(id);
        if (!at) continue;
        img.style.left = `${at.x - 10}px`;
        img.style.top = `${at.y - 10}px`;
      }
    };

    const tick = () => {
      if (!running) return;
      if (document.visibilityState === "visible") paint();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      running = false;
      cancelAnimationFrame(frame);
      for (const img of images.values()) img.remove();
      images.clear();
    };
  }, []);

  return (
    <div
      ref={layer}
      style={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 1,
      }}
    />
  );
};
