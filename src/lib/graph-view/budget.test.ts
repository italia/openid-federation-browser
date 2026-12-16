import { describe, expect, it } from "vitest";
import { EntityType } from "../openid-federation/types";
import { limitVisible, nodeBudget } from "./budget";
import { ViewNode } from "./types";

const viewNode = (id: string, entityType?: EntityType): ViewNode => ({
  id,
  label: id,
  fill: "#000",
  entityType,
});

describe("limitVisible", () => {
  it("draws a graph that fits the budget", () => {
    const nodes = [viewNode("a", EntityType.Anchor), viewNode("b")];
    const edges = [{ id: "a-b", source: "a", target: "b" }];
    const drawn = limitVisible(nodes, edges, 10);
    expect(drawn.omitted).toBe(0);
    expect(drawn.nodes).toEqual(nodes);
    expect(drawn.edges).toEqual(edges);
  });

  it("keeps anchors and drops the extra leaves", () => {
    const nodes = [
      viewNode("leaf-a", EntityType.Leaf),
      viewNode("anchor", EntityType.Anchor),
      viewNode("leaf-b", EntityType.Leaf),
    ];
    const edges = [
      { id: "anchor-leaf-a", source: "anchor", target: "leaf-a" },
      { id: "anchor-leaf-b", source: "anchor", target: "leaf-b" },
    ];
    const drawn = limitVisible(nodes, edges, 1);
    expect(drawn.nodes.map((node) => node.id)).toEqual(["anchor"]);
    expect(drawn.edges).toEqual([]);
    expect(drawn.omitted).toBe(2);
  });

  it("keeps subordinates of an opened cluster ahead of other intermediates", () => {
    const nodes = [
      viewNode("mid-a", EntityType.Intermediate),
      viewNode("mid-b", EntityType.Intermediate),
      viewNode("mid-c", EntityType.Intermediate),
      { ...viewNode("leaf", EntityType.Leaf), opened: true },
    ];
    const drawn = limitVisible(nodes, [], 3);
    expect(drawn.nodes.map((node) => node.id).sort()).toEqual([
      "leaf",
      "mid-a",
      "mid-b",
    ]);
    expect(drawn.omitted).toBe(1);
  });

  it("keeps an entity pulled out of a cluster ahead of other leaves", () => {
    const nodes = [
      viewNode("leaf-a", EntityType.Leaf),
      viewNode("anchor", EntityType.Anchor),
      { ...viewNode("leaf-b", EntityType.Leaf), extracted: true },
    ];
    const drawn = limitVisible(nodes, [], 2);
    expect(drawn.nodes.map((node) => node.id)).toEqual(["anchor", "leaf-b"]);
  });

  it("gives sigma a higher ceiling than the legacy renderer", () => {
    expect(nodeBudget("sigma")).toBeGreaterThan(nodeBudget("reagraph"));
  });
});
