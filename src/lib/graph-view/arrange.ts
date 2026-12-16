import { LayoutKind } from "./types";

export interface ArrangePoint {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface LayoutNode {
  id: string;
  r: number;
}

export interface LayoutEdge {
  source: string;
  target: string;
}

/** Arc, facing away from the previous center, for a nested star. */
const OUTWARD_ARC = (150 * Math.PI) / 180;

const CELL = (points: ArrangePoint[], gap: number) => {
  const maxR = points.reduce((max, point) => Math.max(max, point.r), 1);
  return Math.max(gap + maxR * 2, 1);
};

/**
 * Push points apart until each pair is at least the sum of their radii plus
 * `gap` apart. Coordinates are already in the same space as `gap` (pixels).
 */
export const separatePoints = (
  points: ArrangePoint[],
  gap: number,
): ArrangePoint[] => {
  const next = points.map((point) => ({ ...point }));
  if (next.length < 2) return next;

  const cell = CELL(next, gap);
  for (let iteration = 0; iteration < 16; iteration += 1) {
    const bins = new Map<string, number[]>();
    next.forEach((point, index) => {
      const key = `${Math.floor(point.x / cell)}:${Math.floor(point.y / cell)}`;
      const bucket = bins.get(key);
      if (bucket) bucket.push(index);
      else bins.set(key, [index]);
    });

    let moved = false;
    for (let i = 0; i < next.length; i += 1) {
      const left = next.at(i);
      if (!left) continue;
      const cx = Math.floor(left.x / cell);
      const cy = Math.floor(left.y / cell);
      for (let ox = -1; ox <= 1; ox += 1) {
        for (let oy = -1; oy <= 1; oy += 1) {
          const neighbors = bins.get(`${cx + ox}:${cy + oy}`);
          if (!neighbors) continue;
          for (const j of neighbors) {
            if (j <= i) continue;
            const right = next.at(j);
            if (!right) continue;
            const dx = right.x - left.x;
            const dy = right.y - left.y;
            const distance = Math.hypot(dx, dy) || 0.01;
            const needed = left.r + right.r + gap;
            if (distance >= needed) continue;
            const push = (needed - distance) / 2;
            const ux = dx / distance;
            const uy = dy / distance;
            left.x -= ux * push;
            left.y -= uy * push;
            right.x += ux * push;
            right.y += uy * push;
            moved = true;
          }
        }
      }
    }
    if (!moved) break;
  }

  return next;
};

/**
 * Pull every point toward the group center, then separate again so no pair
 * ends closer than the sum of the radii plus `gap`.
 */
export const shrinkPoints = (
  points: ArrangePoint[],
  gap: number,
): ArrangePoint[] => {
  const next = points.map((point) => ({ ...point }));
  if (next.length < 2) return next;

  const cx = next.reduce((sum, point) => sum + point.x, 0) / next.length;
  const cy = next.reduce((sum, point) => sum + point.y, 0) / next.length;
  next.forEach((point, index) => {
    const dx = point.x - cx;
    const dy = point.y - cy;
    const distance = Math.hypot(dx, dy);
    const angle =
      distance < 0.01
        ? (2 * Math.PI * index) / next.length
        : Math.atan2(dy, dx);
    point.x = cx + Math.cos(angle);
    point.y = cy + Math.sin(angle);
  });

  return separatePoints(next, gap);
};

interface Forest {
  byId: Map<string, LayoutNode>;
  children: Map<string, string[]>;
  roots: string[];
}

/** First superior wins. A back edge is cut so a cycle still has a root. */
const indexForest = (nodes: LayoutNode[], edges: LayoutEdge[]): Forest => {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map<string, string[]>();
  const parent = new Map<string, string>();
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    if (edge.source === edge.target || parent.has(edge.target)) continue;
    parent.set(edge.target, edge.source);
    const list = children.get(edge.source);
    if (list) list.push(edge.target);
    else children.set(edge.source, [edge.target]);
  }

  const color = new Map<string, number>();
  const walk = (id: string) => {
    color.set(id, 1);
    const kept: string[] = [];
    for (const kid of children.get(id) ?? []) {
      const state = color.get(kid) ?? 0;
      if (state === 1) {
        parent.delete(kid);
        continue;
      }
      if (state === 0) walk(kid);
      kept.push(kid);
    }
    children.set(id, kept);
    color.set(id, 2);
  };
  for (const node of nodes) {
    if ((color.get(node.id) ?? 0) === 0) walk(node.id);
  }

  return {
    byId,
    children,
    roots: nodes.map((node) => node.id).filter((id) => !parent.has(id)),
  };
};

const pointsFrom = (
  nodes: LayoutNode[],
  positions: Map<string, { x: number; y: number }>,
): ArrangePoint[] =>
  nodes.map((node) => {
    const at = positions.get(node.id) ?? { x: 0, y: 0 };
    return { id: node.id, x: at.x, y: at.y, r: node.r };
  });

interface StarNode {
  id: string;
  orbit: number;
  extent: number;
  children: StarNode[];
}

const layoutStar = (
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  gap: number,
): ArrangePoint[] => {
  const { byId, children, roots } = indexForest(nodes, edges);
  const seen = new Set<string>();

  const orbitFor = (
    radius: number,
    kids: StarNode[],
    fullCircle: boolean,
  ): number => {
    let orbit = 0;
    for (const kid of kids) {
      orbit = Math.max(orbit, radius + (byId.get(kid.id)?.r ?? 0) + gap);
    }
    const count = kids.length;
    if (count < 2) return orbit;
    const step = fullCircle ? (2 * Math.PI) / count : OUTWARD_ARC / (count - 1);
    const sine = Math.sin(step / 2);
    if (sine < 1e-6) return orbit;
    const pairs = fullCircle ? count : count - 1;
    for (let index = 0; index < pairs; index += 1) {
      const left = kids.at(index);
      const right = kids.at((index + 1) % count);
      if (!left || !right) continue;
      const needed = (left.extent + right.extent + gap) / (2 * sine);
      if (needed > orbit) orbit = needed;
    }
    return orbit;
  };

  const measure = (id: string, fullCircle: boolean): StarNode => {
    const radius = byId.get(id)?.r ?? 0;
    if (seen.has(id)) return { id, orbit: 0, extent: radius, children: [] };
    seen.add(id);
    const kids = (children.get(id) ?? []).map((kid) => measure(kid, false));
    const orbit = orbitFor(radius, kids, fullCircle);
    const extent = kids.reduce(
      (max, kid) => Math.max(max, orbit + kid.extent),
      radius,
    );
    return { id, orbit, extent, children: kids };
  };

  const positions = new Map<string, { x: number; y: number }>();
  const place = (
    node: StarNode,
    x: number,
    y: number,
    outward: number | null,
  ) => {
    positions.set(node.id, { x, y });
    const count = node.children.length;
    node.children.forEach((kid, index) => {
      const angle =
        outward === null
          ? (2 * Math.PI * index) / count
          : count === 1
            ? outward
            : outward - OUTWARD_ARC / 2 + (OUTWARD_ARC * index) / (count - 1);
      place(
        kid,
        x + node.orbit * Math.cos(angle),
        y + node.orbit * Math.sin(angle),
        angle,
      );
    });
  };

  let cursor = 0;
  for (const rootId of roots) {
    const tree = measure(rootId, true);
    place(tree, cursor + tree.extent, 0, null);
    cursor += tree.extent * 2 + gap;
  }
  return pointsFrom(nodes, positions);
};

const layoutTree = (
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  gap: number,
  upward: boolean,
): ArrangePoint[] => {
  const { byId, children, roots } = indexForest(nodes, edges);
  const widths = new Map<string, number>();
  const widthOf = (id: string): number => {
    const cached = widths.get(id);
    if (cached !== undefined) return cached;
    const radius = byId.get(id)?.r ?? 0;
    const kids = children.get(id) ?? [];
    const self = radius * 2;
    if (kids.length === 0) {
      widths.set(id, self);
      return self;
    }
    let sum = 0;
    for (const kid of kids) sum += widthOf(kid);
    sum += gap * (kids.length - 1);
    const value = Math.max(self, sum);
    widths.set(id, value);
    return value;
  };

  const pitch = nodes.reduce((max, node) => Math.max(max, node.r * 2), 0) + gap;
  const positions = new Map<string, { x: number; y: number }>();
  const place = (id: string, left: number, depth: number) => {
    if (positions.has(id)) return;
    const span = widthOf(id);
    const kids = children.get(id) ?? [];
    const kidsSpan =
      kids.length === 0
        ? 0
        : kids.reduce((sum, kid) => sum + widthOf(kid), 0) +
          gap * (kids.length - 1);
    positions.set(id, {
      x: left + span / 2,
      y: (upward ? -1 : 1) * depth * pitch,
    });
    let childLeft = left + (span - kidsSpan) / 2;
    for (const kid of kids) {
      place(kid, childLeft, depth + 1);
      childLeft += widthOf(kid) + gap;
    }
  };

  let cursor = 0;
  for (const rootId of roots) {
    place(rootId, cursor, 0);
    cursor += widthOf(rootId) + gap;
  }
  return pointsFrom(nodes, positions);
};

/**
 * Places every node. Edges point from superior to subordinate.
 * Pixel space, y growing downward. Several roots sit side by side.
 */
export const layoutPoints = (
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  kind: LayoutKind,
  gap: number,
): ArrangePoint[] => {
  if (kind === "star") return layoutStar(nodes, edges, gap);
  return layoutTree(nodes, edges, gap, kind === "tree-up");
};

/** Visible-node radius: a collapsed group is drawn larger than a single entity. */
export const layoutView = (
  nodes: { id: string; collapsedChildren?: number }[],
  edges: LayoutEdge[],
  kind: LayoutKind,
  gap: number,
): ArrangePoint[] =>
  layoutPoints(
    nodes.map((node) => ({
      id: node.id,
      r: node.collapsedChildren ? 14 : 8,
    })),
    edges,
    kind,
    gap,
  );
