import { describe, expect, it } from "vitest";
import { EntityType } from "../openid-federation/types";
import { genNode } from "../graph-data/utils";
import { LiveGraph } from "./liveGraph";

const info = (id: string) =>
  genNode({
    type: EntityType.Leaf,
    immDependants: [],
    ec: { entity: id, subordinates: {}, payload: {} },
  } as never);

describe("LiveGraph", () => {
  it("admits each entity once, ignoring a trailing slash", () => {
    const live = new LiveGraph();
    const ids = Array.from(
      { length: 1000 },
      (_, index) => `https://entity-${index}.example`,
    );

    expect(live.admit(ids)).toHaveLength(1000);
    expect(live.admit([`${ids[0]}/`, ids[1], ""])).toEqual([]);
    expect(live.isQueued(ids[0])).toBe(true);
  });

  it("keeps payloads out of the live graph and queues each one once", () => {
    const live = new LiveGraph();
    const anchor = info("https://anchor.example");
    live.link({ nodes: [anchor], edges: [] }, anchor.id, undefined);
    const leaf = info("https://leaf.example");
    live.link({ nodes: [anchor, leaf], edges: [] }, leaf.id, {
      originId: anchor.id,
      originIsParent: true,
    });

    expect(live.graph.nodes.map((node) => node.id)).toEqual([
      anchor.id,
      leaf.id,
    ]);
    expect(live.graph.nodes.every((node) => node.info === undefined)).toBe(
      true,
    );
    expect(live.graph.edges).toHaveLength(1);

    const first = live.take();
    expect(first?.payloads.nodes.map((node) => node.id).sort()).toEqual([
      anchor.id,
      leaf.id,
    ]);
    expect(first?.nodes).toHaveLength(2);
    expect(first?.edges).toHaveLength(1);
    expect(live.take()).toBeUndefined();
  });

  it("replaces stored topology instead of appending to it", () => {
    const live = new LiveGraph();
    live.replace({
      nodes: [info("https://old.example")],
      edges: [],
    });
    live.take();
    live.replace({
      nodes: [info("https://next.example")],
      edges: [],
    });
    const write = live.take();
    expect(write?.clear).toBe(true);
    expect(write?.nodes.map((node) => node.id)).toEqual([
      "https://next.example",
    ]);
    expect(write?.dropNodes).toEqual([]);
  });

  it("admits an existing entity when refreshing", () => {
    const live = new LiveGraph();
    const anchor = info("https://anchor.example");
    live.link({ nodes: [anchor], edges: [] }, anchor.id, undefined);

    expect(live.admit([anchor.id])).toEqual([]);
    expect(live.admit([anchor.id], { refresh: true })).toEqual([anchor.id]);
    expect(live.admit([`${anchor.id}/`], { refresh: true })).toEqual([]);
  });

  it("refreshes a stored entity and queues its payload again", () => {
    const live = new LiveGraph();
    const anchor = info("https://anchor.example");
    live.link({ nodes: [anchor], edges: [] }, anchor.id, undefined);
    live.take();
    const next = info("https://anchor.example");
    next.fill = "#222222";

    expect(live.refreshNode(next)).toBe(true);

    const write = live.take();
    expect(write?.payloads.nodes.map((node) => node.id)).toEqual([anchor.id]);
    expect(write?.nodes.map((node) => node.fill)).toEqual(["#222222"]);
    expect(live.node(anchor.id)?.fill).toBe("#222222");
  });

  it("removes one entity without clearing the rest", () => {
    const live = new LiveGraph();
    const kept = info("https://kept.example");
    const gone = info("https://gone.example");
    live.replace({ nodes: [kept, gone], edges: [] });
    live.take();
    live.removeMembers([gone.id], []);
    const write = live.take();
    expect(write?.dropNodes).toEqual(["https://gone.example"]);
    expect(write?.clear).toBe(false);
    expect(live.hasNode(gone.id)).toBe(false);
    expect(live.hasNode(kept.id)).toBe(true);
  });

  it("drops a removed entity from the stored topology", () => {
    const live = new LiveGraph();
    const kept = info("https://kept.example");
    const gone = info("https://gone.example");
    live.replace({ nodes: [kept, gone], edges: [] });
    live.take();
    live.diff({ nodes: [kept], edges: [] });
    const write = live.take();
    expect(write?.dropNodes).toEqual(["https://gone.example"]);
    expect(write?.nodes).toEqual([]);
    expect(live.hasNode(gone.id)).toBe(false);
    expect(live.hasNode(kept.id)).toBe(true);
  });
});
