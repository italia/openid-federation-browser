import { describe, expect, it } from "vitest";
import { GraphNode } from "./graph-data/types";
import { EntityStore } from "./entity-store";
import { NodeInfo } from "./openid-federation/types";

const info = (id: string, jwt = "jwt-body"): NodeInfo =>
  ({ ec: { entity: id, jwt } }) as NodeInfo;

const node = (id: string, jwt = "jwt-body"): GraphNode =>
  ({
    id,
    label: id,
    info: info(id, jwt),
  }) as GraphNode;

describe("EntityStore primary memory", () => {
  it("drops a released entity from primary memory", async () => {
    const store = new EntityStore();
    await store.putGraph({ nodes: [node("https://a.example")], edges: [] });
    expect(store.account().payloads).toBe(1);
    expect(store.account().bytes).toBeGreaterThan(0);

    store.release("https://a.example");

    expect(store.account().payloads).toBe(0);
    expect(store.account().bytes).toBe(0);
    expect(store.account().open).toBe(0);
  });

  it("keeps the open resource when releasing everything else", async () => {
    const store = new EntityStore();
    await store.putGraph({
      nodes: [node("https://open.example"), node("https://idle.example")],
      edges: [],
    });
    store.hold("https://open.example");

    store.releaseUnpinned();

    expect(store.account().payloads).toBe(1);
    expect(store.account().open).toBe(1);
    expect(await store.get("https://open.example")).toBeDefined();
    expect(await store.get("https://idle.example")).toBeUndefined();
  });

  it("does not read storage when nothing is selected", async () => {
    const store = new EntityStore();
    const graph = { nodes: [node("https://a.example")], edges: [] };
    expect(await store.hydrate(graph, [])).toBe(graph);
  });

  it("reports no database when IndexedDB is missing", async () => {
    const store = new EntityStore();
    expect(await store.statistics()).toBeNull();
  });
});
