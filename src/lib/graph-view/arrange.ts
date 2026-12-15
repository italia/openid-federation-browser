export interface ArrangePoint {
  id: string;
  x: number;
  y: number;
  r: number;
}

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
