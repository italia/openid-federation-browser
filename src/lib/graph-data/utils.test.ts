import { describe, expect, it } from "vitest";
import { EntityType, NodeInfo } from "../openid-federation/types";
import { Graph, GraphNode } from "./types";
import {
  genEdge,
  genNode,
  linkDiscovery,
  NEUTRAL_EDGE_FILL,
  INVALID_EDGE_FILL,
  removeEntities,
  removeSubGraph,
  subordinateClosure,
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

describe("removeEntities", () => {
  it("drops the selected entities and every link that touches them", () => {
    const graph: Graph = {
      nodes: [
        node("https://anchor.example"),
        node("https://mid.example"),
        node("https://leaf.example"),
      ],
      edges: [
        {
          id: "anchor-mid",
          source: "https://anchor.example",
          target: "https://mid.example",
          label: "anchor-mid",
        },
        {
          id: "mid-leaf",
          source: "https://mid.example",
          target: "https://leaf.example",
          label: "mid-leaf",
        },
      ],
    };

    const next = removeEntities(graph, ["https://mid.example/"]);

    expect(next.nodes.map((item) => item.id)).toEqual([
      "https://anchor.example",
      "https://leaf.example",
    ]);
    expect(next.edges).toEqual([]);
  });
});

const chain = (): Graph => ({
  nodes: [
    node("https://anchor.example"),
    node("https://mid.example"),
    node("https://leaf.example"),
    node("https://other.example"),
  ],
  edges: [
    {
      id: "anchor-mid",
      source: "https://anchor.example",
      target: "https://mid.example",
      label: "anchor-mid",
    },
    {
      id: "mid-leaf",
      source: "https://mid.example",
      target: "https://leaf.example",
      label: "mid-leaf",
    },
    {
      id: "anchor-other",
      source: "https://anchor.example",
      target: "https://other.example",
      label: "anchor-other",
    },
  ],
});

describe("subordinateClosure", () => {
  it("keeps the selected entity and drops its parent", () => {
    expect(subordinateClosure(chain(), ["https://mid.example/"])).toEqual([
      "https://mid.example",
      "https://leaf.example",
    ]);
  });

  it("includes every descendant of the selected entities", () => {
    expect(
      subordinateClosure(chain(), ["https://anchor.example"]).sort(),
    ).toEqual([
      "https://anchor.example",
      "https://leaf.example",
      "https://mid.example",
      "https://other.example",
    ]);
  });

  it("removes a shared subordinate once and leaves the other parent", () => {
    const graph = chain();
    graph.edges.push({
      id: "other-leaf",
      source: "https://other.example",
      target: "https://leaf.example",
      label: "other-leaf",
    });

    const ids = subordinateClosure(graph, ["https://mid.example"]);
    expect(ids).toEqual(["https://mid.example", "https://leaf.example"]);

    const next = removeEntities(graph, ids);
    expect(next.nodes.map((item) => item.id)).toEqual([
      "https://anchor.example",
      "https://other.example",
    ]);
    expect(next.edges.map((edge) => edge.id)).toEqual(["anchor-other"]);
  });

  it("does not follow an entity that only shares a prefix", () => {
    const graph: Graph = {
      nodes: [node("https://a.example"), node("https://a.example.evil")],
      edges: [],
    };
    expect(subordinateClosure(graph, ["https://a.example"])).toEqual([
      "https://a.example",
    ]);
  });

  it("stops when edges form a cycle", () => {
    const graph: Graph = {
      nodes: [node("https://a.example"), node("https://b.example")],
      edges: [
        {
          id: "a-b",
          source: "https://a.example",
          target: "https://b.example",
          label: "a-b",
        },
        {
          id: "b-a",
          source: "https://b.example",
          target: "https://a.example",
          label: "b-a",
        },
      ],
    };
    expect(subordinateClosure(graph, ["https://a.example"]).sort()).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
  });

  it("keeps a selected id that is not in the graph", () => {
    expect(subordinateClosure(chain(), ["https://missing.example"])).toEqual([
      "https://missing.example",
    ]);
  });
});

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
