import { describe, expect, it } from "vitest";
import { separatePoints, shrinkPoints } from "./arrange";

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
});
