import { describe, expect, it } from "vitest";
import { GraphEdge, GraphNode } from "../graph-data/types";
import { EntityType } from "../openid-federation/types";
import {
  clusteringActive,
  hasCollapsedChildren,
  isClusterParent,
  projectVisible,
  REVEAL_AT,
  revealFilter,
} from "./project";

const node = (id: string, type: EntityType): GraphNode =>
  ({
    id,
    label: id,
    fill: "#000",
    entityType: type,
  }) as GraphNode;

const edge = (source: string, target: string): GraphEdge =>
  ({
    id: `${source}-${target}`,
    source,
    target,
    label: `${source}-${target}`,
  }) as GraphEdge;

describe("projectVisible", () => {
  it("keeps a small graph fully visible", () => {
    const nodes = [
      node("anchor", EntityType.Anchor),
      node("leaf", EntityType.Leaf),
    ];
    const edges = [edge("anchor", "leaf")];
    const view = projectVisible(nodes, edges, {
      expanded: [],
      revealed: [],
      logos: false,
      showLabels: true,
    });
    expect(view.nodes.map((item) => item.id)).toEqual(["anchor", "leaf"]);
    expect(clusteringActive(nodes, edges)).toBe(false);
  });

  it("collapses children of an intermediate once the graph is large", () => {
    const anchor = node("anchor", EntityType.Anchor);
    const leaves = Array.from({ length: 40 }, (_, index) =>
      node(`leaf-${index}`, EntityType.Leaf),
    );
    const nodes = [anchor, ...leaves];
    const edges = leaves.map((leaf) => edge("anchor", leaf.id));
    const collapsed = projectVisible(nodes, edges, {
      expanded: [],
      revealed: [],
      logos: false,
      showLabels: true,
    });
    expect(collapsed.nodes.map((item) => item.id)).toEqual(["anchor"]);
    expect(collapsed.nodes[0].label).toContain("(40)");
    expect(hasCollapsedChildren(nodes, edges, "anchor", [])).toBe(true);
    expect(isClusterParent(nodes, edges, "anchor")).toBe(true);
    expect(isClusterParent(nodes, edges, "leaf-0")).toBe(false);
    expect(clusteringActive(nodes, edges)).toBe(true);

    const opened = projectVisible(nodes, edges, {
      expanded: ["anchor"],
      revealed: [],
      logos: false,
      showLabels: true,
    });
    expect(opened.nodes).toHaveLength(41);
    expect(
      opened.nodes
        .filter((item) => item.id !== "anchor")
        .every((item) => item.opened),
    ).toBe(true);
    expect(opened.nodes[0].opened).toBe(true);

    const extracted = projectVisible(nodes, edges, {
      expanded: [],
      revealed: ["leaf-3"],
      logos: false,
      showLabels: true,
    });
    expect(extracted.nodes.map((item) => item.id)).toEqual([
      "anchor",
      "leaf-3",
    ]);
    expect(extracted.nodes[0].label).toContain("(39)");
    expect(extracted.nodes[1].extracted).toBe(true);
    expect(extracted.edges.map((item) => item.id)).toEqual(["anchor-leaf-3"]);
  });
});

describe("revealFilter", () => {
  it("extracts a narrow name match and ignores an empty or wide query", () => {
    expect(revealFilter("", ["leaf-0", "leaf-1"])).toEqual([]);
    expect(revealFilter("  ", ["leaf-0"])).toEqual([]);
    expect(revealFilter("leaf", ["leaf-0", "leaf-0/"])).toEqual(["leaf-0"]);
    const wide = Array.from(
      { length: REVEAL_AT + 1 },
      (_, index) => `leaf-${index}`,
    );
    expect(revealFilter("leaf", wide)).toEqual([]);
  });
});
