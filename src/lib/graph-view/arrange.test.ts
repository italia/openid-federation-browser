import { describe, expect, it } from "vitest";
import {
  layoutPoints,
  separatePoints,
  shrinkPoints,
  spiralPoint,
} from "./arrange";

describe("spiralPoint", () => {
  it("starts beside the origin and moves outward", () => {
    const first = spiralPoint(0, 20);
    const later = spiralPoint(9, 20);
    expect(Math.hypot(first.x, first.y)).toBeCloseTo(20);
    expect(Math.hypot(later.x, later.y)).toBeGreaterThan(
      Math.hypot(first.x, first.y),
    );
  });
});

describe("separatePoints", () => {
  it("keeps a pixel gap between overlapping points", () => {
    const separated = separatePoints(
      [
        { id: "a", x: 0, y: 0, r: 8 },
        { id: "b", x: 1, y: 0, r: 8 },
      ],
      24,
    );
    const [a, b] = separated;
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(8 + 8 + 24);
  });

  it("unpacks stacked points and then leaves them where they are", () => {
    const stacked = Array.from({ length: 8 }, (_, index) => ({
      id: `n${index}`,
      x: 0,
      y: 0,
      r: 4,
    }));
    const once = separatePoints(stacked, 10);
    const twice = separatePoints(once, 10);
    for (let i = 0; i < once.length; i += 1) {
      for (let j = i + 1; j < once.length; j += 1) {
        const left = once.at(i);
        const right = once.at(j);
        if (!left || !right) continue;
        expect(
          Math.hypot(right.x - left.x, right.y - left.y),
        ).toBeGreaterThanOrEqual(4 + 4 + 10 - 0.5);
      }
      expect(twice.at(i)?.x).toBeCloseTo(once.at(i)?.x ?? 0);
      expect(twice.at(i)?.y).toBeCloseTo(once.at(i)?.y ?? 0);
    }
  });
});

describe("shrinkPoints", () => {
  it("pulls distant points together down to the configured gap", () => {
    const shrunk = shrinkPoints(
      [
        { id: "a", x: 0, y: 0, r: 8 },
        { id: "b", x: 400, y: 0, r: 8 },
        { id: "c", x: 0, y: 400, r: 8 },
      ],
      24,
    );
    const [a, b, c] = shrunk;
    const span = Math.max(
      Math.hypot(b.x - a.x, b.y - a.y),
      Math.hypot(c.x - a.x, c.y - a.y),
      Math.hypot(c.x - b.x, c.y - b.y),
    );
    expect(span).toBeLessThan(200);
    for (const [left, right] of [
      [a, b],
      [a, c],
      [b, c],
    ] as const) {
      expect(
        Math.hypot(right.x - left.x, right.y - left.y),
      ).toBeGreaterThanOrEqual(8 + 8 + 24 - 0.5);
    }
  });

  it("does not move a group that is already packed to the gap", () => {
    const packed = shrinkPoints(
      [
        { id: "a", x: 0, y: 0, r: 8 },
        { id: "b", x: 400, y: 0, r: 8 },
        { id: "c", x: 0, y: 400, r: 8 },
      ],
      24,
    );
    const again = shrinkPoints(packed, 24);
    for (let index = 0; index < packed.length; index += 1) {
      expect(again.at(index)?.x).toBeCloseTo(packed.at(index)?.x ?? 0);
      expect(again.at(index)?.y).toBeCloseTo(packed.at(index)?.y ?? 0);
    }
  });
});

const at = (points: { id: string; x: number; y: number }[], id: string) => {
  const point = points.find((item) => item.id === id);
  if (!point) throw new Error(`missing ${id}`);
  return point;
};

describe("layoutPoints", () => {
  const nodes = [
    { id: "ta", r: 8 },
    { id: "mid", r: 8 },
    { id: "leaf", r: 8 },
    { id: "sib", r: 8 },
  ];
  const edges = [
    { source: "ta", target: "mid" },
    { source: "ta", target: "sib" },
    { source: "mid", target: "leaf" },
  ];

  it("rings a trust anchor and keeps the next level outside it", () => {
    const placed = layoutPoints(nodes, edges, "star", 24);
    const ta = at(placed, "ta");
    const mid = at(placed, "mid");
    const leaf = at(placed, "leaf");
    const sib = at(placed, "sib");
    expect(Math.hypot(sib.x - mid.x, sib.y - mid.y)).toBeGreaterThanOrEqual(
      8 + 8 + 24 - 0.5,
    );
    const midSpan = Math.hypot(mid.x - ta.x, mid.y - ta.y);
    const leafSpan = Math.hypot(leaf.x - ta.x, leaf.y - ta.y);
    expect(leafSpan).toBeGreaterThan(midSpan);
    const outward =
      (mid.x - ta.x) * (leaf.x - mid.x) + (mid.y - ta.y) * (leaf.y - mid.y);
    expect(outward).toBeGreaterThan(0);
  });

  it("puts the trust anchor above its subordinates", () => {
    const placed = layoutPoints(nodes, edges, "tree-down", 24);
    const ta = at(placed, "ta");
    const mid = at(placed, "mid");
    const sib = at(placed, "sib");
    expect(ta.y).toBeLessThan(mid.y);
    expect(ta.y).toBeLessThan(sib.y);
    expect(Math.hypot(sib.x - mid.x, sib.y - mid.y)).toBeGreaterThanOrEqual(
      8 + 8 + 24 - 0.5,
    );
  });

  it("puts the trust anchor below its subordinates", () => {
    const placed = layoutPoints(nodes, edges, "tree-up", 24);
    const ta = at(placed, "ta");
    const mid = at(placed, "mid");
    const sib = at(placed, "sib");
    expect(ta.y).toBeGreaterThan(mid.y);
    expect(ta.y).toBeGreaterThan(sib.y);
  });
});
