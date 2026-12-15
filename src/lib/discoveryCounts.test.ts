import { describe, expect, it } from "vitest";
import { discoveryCounts } from "./discoveryCounts";

describe("discoveryCounts", () => {
  it("counts the anchor plus every entity still queued", () => {
    expect(discoveryCounts(1, 33000)).toEqual({ done: 1, total: 33001 });
  });

  it("keeps the total when a queued entity joins the graph", () => {
    expect(discoveryCounts(2, 32999)).toEqual({ done: 2, total: 33001 });
  });

  it("drops a failed fetch from the total", () => {
    expect(discoveryCounts(1, 32999)).toEqual({ done: 1, total: 33000 });
  });

  it("hides the bar when nothing is pending", () => {
    expect(discoveryCounts(33001, 0)).toBeNull();
  });
});
