import { describe, expect, it } from "vitest";
import { GraphNode } from "./graph-data/types";
import { EntityStore } from "./entity-store";
import { LoggedError, MAX_LOGGED_ERRORS } from "./errors";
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

const logged = (id: string, at = 1): LoggedError => ({
  id,
  at,
  source: "discovery",
  message: id,
  detail: id,
});

describe("EntityStore error log", () => {
  it("keeps the earliest 12000 errors when IndexedDB is missing", async () => {
    const store = new EntityStore();
    await store.appendErrors([logged("oldest", 1)]);
    await store.appendErrors(
      Array.from({ length: MAX_LOGGED_ERRORS }, (_, index) =>
        logged(`n${index}`, index + 2),
      ),
    );

    const saved = await store.readErrors();

    expect(saved).toHaveLength(MAX_LOGGED_ERRORS);
    expect(saved[0]?.id).toBe("n0");
    expect(saved.at(-1)?.id).toBe("oldest");
    expect(
      saved.some((entry) => entry.id === `n${MAX_LOGGED_ERRORS - 1}`),
    ).toBe(false);
    expect(await store.countErrors()).toBe(MAX_LOGGED_ERRORS);

    await store.clearErrors();

    expect(await store.readErrors()).toEqual([]);
    expect(await store.countErrors()).toBe(0);
  });

  it("discards messages that arrive after the queue is full", async () => {
    const store = new EntityStore();
    await store.appendErrors([logged("a", 1), logged("b", 2)], 2);
    await store.appendErrors([logged("c", 3)], 2);

    expect((await store.readErrors()).map((entry) => entry.id)).toEqual([
      "a",
      "b",
    ]);
  });

  it("drops the later messages when the maximum shrinks", async () => {
    const store = new EntityStore();
    await store.appendErrors(
      [logged("a", 1), logged("b", 2), logged("c", 3)],
      3,
    );
    await store.trimErrors(1);

    expect((await store.readErrors()).map((entry) => entry.id)).toEqual(["a"]);
  });

  it("shows the first error of a batch above the next one", async () => {
    const store = new EntityStore();
    await store.appendErrors([logged("a", 5), logged("b", 5)]);

    expect((await store.readErrors()).map((entry) => entry.id)).toEqual([
      "a",
      "b",
    ]);
  });
});
