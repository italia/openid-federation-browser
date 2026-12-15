import { describe, expect, it } from "vitest";
import { EntityType, NodeInfo } from "../openid-federation/types";
import { Graph, GraphNode } from "./types";
import { genNode, linkDiscovery, removeSubGraph, updateGraph } from "./utils";

const node = (id: string): GraphNode =>
  ({
    id,
    label: id,
    info: {
      type: EntityType.Leaf,
      immDependants: [],
      ec: { entity: id, subordinates: {} },
    },
  }) as unknown as GraphNode;

describe("removeSubGraph", () => {
  it("removes the selected entity and keeps a different entity that shares a prefix", () => {
    const graph: Graph = {
      nodes: [node("https://a.example"), node("https://a.example.evil")],
      edges: [],
    };

    const next = removeSubGraph(graph, "https://a.example");
    expect(next.nodes.map((item) => item.id)).toEqual([
      "https://a.example.evil",
    ]);
  });

  it("removes descendants reached by edges", () => {
    const graph: Graph = {
      nodes: [node("https://anchor.example"), node("https://leaf.example")],
      edges: [
        {
          id: "edge",
          source: "https://anchor.example",
          target: "https://leaf.example",
          label: "edge",
        },
      ],
    };

    const next = removeSubGraph(graph, "https://anchor.example/");
    expect(next.nodes).toEqual([]);
    expect(next.edges).toEqual([]);
  });
});
