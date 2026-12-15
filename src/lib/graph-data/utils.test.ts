import { describe, expect, it } from "vitest";
import { EntityType, NodeInfo } from "../openid-federation/types";
import { Graph, GraphNode } from "./types";
import {
  genEdge,
  genNode,
  linkDiscovery,
  NEUTRAL_EDGE_FILL,
  INVALID_EDGE_FILL,
  removeSubGraph,
  updateGraph,
} from "./utils";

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

const info = (id: string): NodeInfo =>
  ({
    type: EntityType.Leaf,
    immDependants: [],
    ec: { entity: id, subordinates: {}, payload: { authority_hints: [] } },
  }) as unknown as NodeInfo;

const slim = (id: string): GraphNode => ({ id, label: id }) as GraphNode;

describe("statement colour", () => {
  const parent = info("https://anchor.example");
  const child = info("https://leaf.example");

  it("keeps a missing statement neutral", () => {
    expect(genEdge(parent, child).fill).toBe(NEUTRAL_EDGE_FILL);
  });

  it("marks a downloaded statement that failed validation", () => {
    child.ec.subordinates[parent.ec.entity] = {
      jwt: "stmt",
      valid: false,
      header: { alg: "ES256", kid: "k", typ: "entity-statement+jwt" },
      payload: { iss: parent.ec.entity, sub: child.ec.entity },
    } as unknown as (typeof child.ec.subordinates)[string];
    expect(genEdge(parent, child).fill).toBe(INVALID_EDGE_FILL);
  });
});

describe("updateGraph", () => {
  it("does not add a second node when the id differs only by a trailing slash", () => {
    const graph: Graph = { nodes: [slim("https://leaf.example")], edges: [] };
    const next = updateGraph(info("https://leaf.example/"), graph);
    expect(next.nodes.map((item) => item.id)).toEqual(["https://leaf.example"]);
  });
});

describe("linkDiscovery", () => {
  const parent = slim("https://anchor.example");

  it("links a subordinate from the queued parent when payloads are gone", () => {
    const child = genNode(info("https://leaf.example"));
    const current: Graph = { nodes: [parent], edges: [] };
    const next = linkDiscovery(
      current,
      { nodes: [parent, child], edges: [] },
      "https://leaf.example",
      { originId: parent.id, originIsParent: true },
    );
    expect(next.nodes.map((item) => item.id)).toEqual([
      parent.id,
      "https://leaf.example",
    ]);
    expect(next.edges).toEqual([
      expect.objectContaining({
        source: parent.id,
        target: "https://leaf.example",
      }),
    ]);
  });

  it("keeps the existing node when the discovered id only adds a trailing slash", () => {
    const existing = slim("https://leaf.example");
    const duplicate = genNode(info("https://leaf.example/"));
    const next = linkDiscovery(
      { nodes: [parent, existing], edges: [] },
      { nodes: [parent, duplicate], edges: [] },
      "https://leaf.example/",
      { originId: parent.id, originIsParent: true },
    );
    expect(next.nodes.map((item) => item.id)).toEqual([parent.id, existing.id]);
    expect(next.edges[0]?.target).toBe(existing.id);
    expect(next.edges[0]?.source).toBe(parent.id);
  });

  it("points an authority hint from the discovered node back to the opener", () => {
    const anchor = genNode(info("https://trust.example"));
    const opener = slim("https://leaf.example");
    const next = linkDiscovery(
      { nodes: [opener], edges: [] },
      { nodes: [opener, anchor], edges: [] },
      anchor.id,
      { originId: opener.id, originIsParent: false },
    );
    expect(next.edges[0]?.source).toBe(anchor.id);
    expect(next.edges[0]?.target).toBe(opener.id);
  });
});
