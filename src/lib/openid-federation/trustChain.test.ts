import axios from "axios";
import { generateKeyPair, exportJWK, SignJWT, JWTPayload } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EntityType } from "./types";
import { Graph, GraphEdge, GraphNode } from "../graph-data/types";
import {
  DISCOVERY_REQUEST_TIMEOUT_MS,
  discoverNode,
  discoverNodes,
  evaluateTrustChain,
  fetchEdgeStatement,
  importView,
  isAbortError,
  trustMarkIdentifier,
} from "./trustChain";
import { jsonToPublicKey } from "./utils";

vi.mock("axios", () => ({
  default: { get: vi.fn() },
}));

const node = (id: string, type: EntityType, jwt = `${type}-jwt`): GraphNode =>
  ({
    id,
    label: id,
    info: {
      type,
      immDependants: [],
      ec: {
        entity: id,
        jwt,
        valid: true,
        header: { alg: "ES256", kid: "k", typ: "entity-statement+jwt" },
        payload: { iss: id, sub: id, jwks: { keys: [] } },
        subordinates: {},
      },
    },
  }) as unknown as GraphNode;

const edge = (source: string, target: string, jwt?: string): GraphEdge =>
  ({
    id: `${source}->${target}`,
    source,
    target,
    label: `${source}->${target}`,
    subStatement: jwt
      ? {
          jwt,
          valid: true,
          header: { alg: "ES256", kid: "k", typ: "entity-statement+jwt" },
          payload: { iss: source, sub: target },
        }
      : undefined,
  }) as unknown as GraphEdge;

describe("evaluateTrustChain", () => {
  it("orders a multi-hop chain from the leaf up to the trust anchor", () => {
    const anchor = node(
      "https://anchor.example",
      EntityType.Anchor,
      "anchor-ec",
    );
    const middle = node(
      "https://mid.example",
      EntityType.Intermediate,
      "mid-ec",
    );
    const leaf = node("https://leaf.example", EntityType.Leaf, "leaf-ec");
    const graph: Graph = {
      nodes: [leaf, anchor, middle],
      edges: [
        edge(anchor.id, middle.id, "anchor-about-mid"),
        edge(middle.id, leaf.id, "mid-about-leaf"),
      ],
    };

    const chain = evaluateTrustChain(graph, [leaf.id, middle.id, anchor.id]);
    expect(JSON.parse(chain || "null")).toEqual([
      "leaf-ec",
      "mid-about-leaf",
      "anchor-about-mid",
      "anchor-ec",
    ]);
  });

  it("returns undefined when a subordinate statement is missing", () => {
    const anchor = node("https://anchor.example", EntityType.Anchor);
    const leaf = node("https://leaf.example", EntityType.Leaf);
    const graph: Graph = {
      nodes: [anchor, leaf],
      edges: [edge(anchor.id, leaf.id)],
    };

    expect(evaluateTrustChain(graph, [anchor.id, leaf.id])).toBeUndefined();
  });

  it("returns undefined when the selected nodes are not one connected path", () => {
    const anchor = node("https://anchor.example", EntityType.Anchor);
    const middle = node("https://mid.example", EntityType.Intermediate);
    const leaf = node("https://leaf.example", EntityType.Leaf);
    const graph: Graph = {
      nodes: [anchor, middle, leaf],
      edges: [
        edge(anchor.id, middle.id, "one"),
        edge(middle.id, "https://other.example", "two"),
      ],
    };

    expect(
      evaluateTrustChain(graph, [anchor.id, middle.id, leaf.id]),
    ).toBeUndefined();
  });
});

describe("discoverNode entity matching", () => {
  beforeEach(() => {
    vi.mocked(axios.get).mockReset();
  });

  const childEntity = "https://leaf.example";

  const mockChild = async (hints: string[]) => {
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = jsonToPublicKey({
      ...(await exportJWK(publicKey)),
      kid: "leaf",
      alg: "ES256",
    } as unknown as { [key: string]: string });
    const payload = {
      iss: childEntity,
      sub: childEntity,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 3600,
      jwks: { keys: [jwk] },
      authority_hints: hints,
      metadata: {},
    };
    const jwt = await new SignJWT(payload as unknown as JWTPayload)
      .setProtectedHeader({
        alg: "ES256",
        kid: "leaf",
        typ: "entity-statement+jwt",
      })
      .sign(privateKey);

    vi.mocked(axios.get).mockImplementation(async (url: string) => {
      if (String(url).includes(".well-known/openid-federation"))
        return { data: jwt };
      return { data: "not-a-jwt" };
    });
  };

  const anchorGraph = (): Graph => {
    const graph: Graph = {
      nodes: [node("https://anchor.example", EntityType.Anchor)],
      edges: [],
    };
    graph.nodes[0].info.ec.payload.metadata = {
      federation_entity: {
        federation_fetch_endpoint: "https://anchor.example/fetch",
      },
    } as GraphNode["info"]["ec"]["payload"]["metadata"];
    return graph;
  };

  it("does not fetch subordinate statements while discovering an entity", async () => {
    await mockChild(["https://anchor.example/", "https://anchor.example.evil"]);
    await discoverNode(childEntity, anchorGraph());

    const urls = vi.mocked(axios.get).mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes("/fetch"))).toBe(false);
  });
});

describe("fetchEdgeStatement", () => {
  beforeEach(() => {
    vi.mocked(axios.get).mockReset();
  });

  it("requests the parent fetch endpoint for the child", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.mocked(axios.get).mockResolvedValue({ data: "not-a-jwt" });
    const parent = node("https://anchor.example", EntityType.Anchor);
    parent.info.ec.payload.metadata = {
      federation_entity: {
        federation_fetch_endpoint: "https://anchor.example/fetch",
      },
    } as GraphNode["info"]["ec"]["payload"]["metadata"];

    await fetchEdgeStatement(parent.info, "https://leaf.example/");

    const urls = vi.mocked(axios.get).mock.calls.map((call) => String(call[0]));
    expect(urls).toEqual([
      "https://anchor.example/fetch?sub=https://leaf.example/",
    ]);
    consoleError.mockRestore();
  });
});

describe("importView", () => {
  it("recomputes validity instead of trusting the stored flag", async () => {
    const entity = "https://static.example";
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = jsonToPublicKey({
      ...(await exportJWK(publicKey)),
      kid: "static",
      alg: "ES256",
    } as unknown as { [key: string]: string });
    const payload = {
      iss: entity,
      sub: entity,
      iat: 1,
      exp: Math.floor(Date.now() / 1000) + 3600,
      jwks: { keys: [jwk] },
    };
    const jwt = await new SignJWT(payload as unknown as JWTPayload)
      .setProtectedHeader({
        alg: "ES256",
        kid: "static",
        typ: "entity-statement+jwt",
      })
      .sign(privateKey);

    const view = {
      nodes: [
        {
          id: entity,
          label: entity,
          info: {
            type: "Trust Anchor",
            immDependants: [],
            ec: {
              entity,
              jwt,
              valid: false,
              header: {
                alg: "ES256",
                kid: "static",
                typ: "entity-statement+jwt",
              },
              payload,
              subordinates: {},
            },
          },
        },
      ],
      edges: [],
    };

    const imported = await importView(JSON.stringify(view));
    expect(imported.graph.nodes[0].info.ec.valid).toBe(true);
    expect(imported.graph.nodes[0].info.ec.invalidReason).toBeUndefined();
  });

  it("imports an entity when one of its claims has the wrong shape", async () => {
    const entity = "https://static.example";
    const { publicKey, privateKey } = await generateKeyPair("ES256");
    const jwk = jsonToPublicKey({
      ...(await exportJWK(publicKey)),
      kid: "static",
      alg: "ES256",
    } as unknown as { [key: string]: string });
    const payload = {
      iss: entity,
      sub: entity,
      iat: 1,
      exp: Math.floor(Date.now() / 1000) + 3600,
      jwks: { keys: [jwk] },
      metadata: { federation_entity: { contacts: null } },
    };
    const jwt = await new SignJWT(payload as unknown as JWTPayload)
      .setProtectedHeader({
        alg: "ES256",
        kid: "static",
        typ: "entity-statement+jwt",
      })
      .sign(privateKey);

    const imported = await importView(
      JSON.stringify({
        nodes: [
          {
            id: entity,
            label: entity,
            info: {
              type: "Trust Anchor",
              immDependants: [],
              ec: {
                entity,
                jwt,
                valid: false,
                header: {
                  alg: "ES256",
                  kid: "static",
                  typ: "entity-statement+jwt",
                },
                payload,
                subordinates: {},
              },
            },
          },
          {
            id: "https://odd.example",
            label: "https://odd.example",
            info: {
              type: "Leaf",
              immDependants: [],
              ec: {
                entity: "https://odd.example",
                jwt: "not-a-jwt",
                valid: true,
                header: { alg: "ES256", kid: "k", typ: "entity-statement+jwt" },
                payload: {
                  iss: "https://odd.example",
                  sub: "https://odd.example",
                  jwks: { keys: "nope" },
                },
                subordinates: {},
              },
            },
          },
        ],
        edges: [],
      }),
    );

    expect(imported.errors).toEqual([]);
    expect(imported.graph.nodes.map((node) => node.id)).toEqual([
      entity,
      "https://odd.example",
    ]);
    expect(imported.graph.nodes[0].info.ec.valid).toBe(true);
    expect(imported.graph.nodes[0].info.ec.payload.metadata).toEqual({
      federation_entity: { contacts: null },
    });
    expect(imported.graph.nodes[1].info.ec.valid).toBe(false);
  });

  it("imports the remaining entities when one entry is not an entity", async () => {
    const imported = await importView(
      JSON.stringify({
        nodes: [
          { label: "broken" },
          {
            id: "https://kept.example",
            label: "https://kept.example",
            info: {
              type: "Leaf",
              immDependants: [],
              ec: {
                entity: "https://kept.example",
                jwt: "not-a-jwt",
                valid: true,
                header: { alg: "ES256", kid: "k", typ: "entity-statement+jwt" },
                payload: {
                  iss: "https://kept.example",
                  sub: "https://kept.example",
                },
                subordinates: {},
              },
            },
          },
        ],
        edges: [{ source: 1 }],
      }),
    );

    expect(imported.graph.nodes.map((node) => node.id)).toEqual([
      "https://kept.example",
    ]);
    expect(
      imported.errors.map(([label, error]) => [label, error.message]),
    ).toEqual([
      ["broken", "Invalid entity"],
      ["edge 1", "Invalid edge"],
    ]);
  });
});

describe("trustMarkIdentifier", () => {
  it("uses id, then trust_mark_type, then trust_mark_id", () => {
    expect(
      trustMarkIdentifier({
        id: "https://id.example",
        trust_mark_type: "https://type.example",
      }),
    ).toBe("https://id.example");
    expect(
      trustMarkIdentifier({ trust_mark_type: "https://type.example" }),
    ).toBe("https://type.example");
    expect(trustMarkIdentifier({ trust_mark_id: "https://mark.example" })).toBe(
      "https://mark.example",
    );
  });

  it("falls through to the payload when the wrapper has no identifier", () => {
    expect(
      trustMarkIdentifier(
        { trust_mark: "jwt" },
        { trust_mark_id: "https://payload.example" },
      ),
    ).toBe("https://payload.example");
    expect(
      trustMarkIdentifier(
        { id: "" },
        { trust_mark_type: "https://type.example" },
      ),
    ).toBe("https://type.example");
    expect(trustMarkIdentifier(undefined, {})).toBe("");
  });
});

const signedConfiguration = async (entity: string) => {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = jsonToPublicKey({
    ...(await exportJWK(publicKey)),
    kid: "k",
    alg: "ES256",
  } as unknown as { [key: string]: string });
  const payload = {
    iss: entity,
    sub: entity,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 3600,
    jwks: { keys: [jwk] },
    metadata: {},
  };
  return new SignJWT(payload as unknown as JWTPayload)
    .setProtectedHeader({
      alg: "ES256",
      kid: "k",
      typ: "entity-statement+jwt",
    })
    .sign(privateKey);
};

describe("discoverNodes", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.mocked(axios.get).mockReset();
    consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  const entities = (count: number, prefix: string) =>
    Array.from(
      { length: count },
      (_, index) => `https://${prefix}-${index}.example`,
    );

  it("overlaps entity fetches and keeps every discovered node", async () => {
    const ids = entities(4, "node");
    const jwts = new Map(
      await Promise.all(
        ids.map(
          async (entity) =>
            [entity, await signedConfiguration(entity)] as const,
        ),
      ),
    );
    let inFlight = 0;
    let maxInFlight = 0;
    const pending: Array<() => void> = [];

    vi.mocked(axios.get).mockImplementation(
      (url: string) =>
        new Promise((resolve) => {
          const entity = ids.find((item) => String(url).startsWith(`${item}/`));
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          pending.push(() => {
            inFlight -= 1;
            resolve({ data: jwts.get(entity ?? "") ?? "" });
          });
        }),
    );

    const resultPromise = discoverNodes(ids);
    await vi.waitFor(() => {
      expect(pending).toHaveLength(ids.length);
    });
    expect(maxInFlight).toBe(ids.length);
    pending.splice(0).forEach((release) => release());

    const result = await resultPromise;
    expect(result.failed).toEqual([]);
    expect(result.graph.nodes.map((node) => node.id).sort()).toEqual(
      [...ids].sort(),
    );
  });

  it("does not let one failure drop the other entities", async () => {
    const ids = entities(2, "kept");
    const bad = "https://bad.example";
    const jwts = new Map(
      await Promise.all(
        ids.map(
          async (entity) =>
            [entity, await signedConfiguration(entity)] as const,
        ),
      ),
    );
    const pending: Array<() => void> = [];

    vi.mocked(axios.get).mockImplementation((url: string) => {
      if (String(url).includes(bad)) return Promise.reject(new Error("down"));
      const entity = ids.find((item) => String(url).startsWith(`${item}/`));
      return new Promise((resolve) => {
        pending.push(() => resolve({ data: jwts.get(entity ?? "") ?? "" }));
      });
    });

    const resultPromise = discoverNodes([ids[0], bad, ids[1]]);
    await vi.waitFor(() => {
      expect(pending).toHaveLength(ids.length);
    });
    pending.splice(0).forEach((release) => release());

    const result = await resultPromise;
    expect(result.failed.map((failure) => failure.entity)).toEqual([bad]);
    expect(result.graph.nodes.map((node) => node.id).sort()).toEqual(
      [...ids].sort(),
    );
  });

  it("keeps at most 10 discovery requests in flight", async () => {
    const ids = entities(12, "cap");
    let inFlight = 0;
    let maxInFlight = 0;
    const pending: Array<(value: { data: string }) => void> = [];

    vi.mocked(axios.get).mockImplementation(
      () =>
        new Promise((resolve) => {
          inFlight += 1;
          maxInFlight = Math.max(maxInFlight, inFlight);
          pending.push((value) => {
            inFlight -= 1;
            resolve(value);
          });
        }),
    );

    const resultPromise = discoverNodes(ids);
    await vi.waitFor(() => {
      expect(pending).toHaveLength(10);
    });
    expect(vi.mocked(axios.get).mock.calls).toHaveLength(10);
    expect(maxInFlight).toBe(10);

    pending.shift()?.({ data: "not-a-jwt" });
    await vi.waitFor(() => {
      expect(vi.mocked(axios.get).mock.calls).toHaveLength(11);
    });
    expect(maxInFlight).toBe(10);

    let released = 1;
    while (released < ids.length) {
      await vi.waitFor(() => {
        expect(pending.length).toBeGreaterThan(0);
      });
      pending.shift()?.({ data: "not-a-jwt" });
      released += 1;
    }

    const result = await resultPromise;
    expect(result.failed).toHaveLength(ids.length);
    expect(result.graph.nodes).toEqual([]);
    expect(maxInFlight).toBe(10);
  });

  it("drops a hung fetch at the deadline and keeps discovering the rest", async () => {
    const hung = entities(10, "hung");
    const ready = "https://ready.example";
    const jwt = await signedConfiguration(ready);
    const canceled = () =>
      Object.assign(new Error("canceled"), {
        name: "CanceledError",
        code: "ERR_CANCELED",
      });

    vi.useFakeTimers();
    try {
      let inFlight = 0;
      vi.mocked(axios.get).mockImplementation((url, config) => {
        if (String(url).startsWith(`${ready}/`)) {
          return Promise.resolve({ data: jwt });
        }
        const signal = (config as { signal?: AbortSignal } | undefined)?.signal;
        return new Promise((_resolve, reject) => {
          inFlight += 1;
          const finish = () => {
            inFlight -= 1;
            reject(canceled());
          };
          if (signal?.aborted) {
            finish();
            return;
          }
          signal?.addEventListener("abort", finish, { once: true });
        });
      });

      const resultPromise = discoverNodes([...hung, ready]);
      await vi.advanceTimersByTimeAsync(0);
      expect(vi.mocked(axios.get).mock.calls).toHaveLength(10);
      expect(inFlight).toBe(10);

      await vi.advanceTimersByTimeAsync(DISCOVERY_REQUEST_TIMEOUT_MS);

      const result = await resultPromise;
      expect(inFlight).toBe(0);
      expect(vi.mocked(axios.get).mock.calls).toHaveLength(11);
      expect(result.graph.nodes.map((node) => node.id)).toEqual([ready]);
      expect(result.failed.map((failure) => failure.entity).sort()).toEqual(
        [...hung].sort(),
      );
      expect(
        result.failed.every(
          (failure) =>
            failure.error.name === "DiscoveryTimeoutError" &&
            !isAbortError(failure.error),
        ),
      ).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a user abort distinct from a discovery timeout", async () => {
    const entity = "https://stopped.example";
    const controller = new AbortController();
    vi.mocked(axios.get).mockImplementation((_url, config) => {
      const signal = (config as { signal?: AbortSignal } | undefined)?.signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener(
          "abort",
          () => {
            reject(
              Object.assign(new Error("canceled"), {
                name: "CanceledError",
                code: "ERR_CANCELED",
              }),
            );
          },
          { once: true },
        );
      });
    });

    const pending = discoverNode(
      entity,
      { nodes: [], edges: [] },
      controller.signal,
    );
    await vi.waitFor(() => {
      expect(vi.mocked(axios.get)).toHaveBeenCalled();
    });
    controller.abort();

    await expect(pending).rejects.toSatisfy((error: unknown) =>
      isAbortError(error),
    );
  });

  it("reports the progress of an import entity by entity", async () => {
    const ready = "https://ready.example";
    const broken = "https://broken.example";
    const jwt = await signedConfiguration(ready);
    vi.mocked(axios.get).mockImplementation((url) =>
      String(url).startsWith(`${ready}/`)
        ? Promise.resolve({ data: jwt })
        : Promise.reject(new Error("unreachable")),
    );
    const progress: [number, number][] = [];

    const imported = await importView(
      JSON.stringify({ nodes: [ready, broken], edges: [] }),
      { onProgress: (done, total) => progress.push([done, total]) },
    );

    expect(progress).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
    expect(imported.graph.nodes.map((node) => node.id)).toEqual([ready]);
    expect(imported.errors.map(([entity]) => entity)).toEqual([broken]);
  });

  it("keeps the entities already loaded when an import is stopped", async () => {
    const ready = "https://ready.example";
    const jwt = await signedConfiguration(ready);
    const controller = new AbortController();
    vi.mocked(axios.get).mockImplementation((url, config) => {
      if (String(url).startsWith(`${ready}/`)) {
        return Promise.resolve({ data: jwt });
      }
      const signal = (config as { signal?: AbortSignal } | undefined)?.signal;
      return new Promise((_resolve, reject) => {
        signal?.addEventListener(
          "abort",
          () => {
            reject(
              Object.assign(new Error("canceled"), {
                name: "CanceledError",
                code: "ERR_CANCELED",
              }),
            );
          },
          { once: true },
        );
      });
    });
    const progress: number[] = [];

    const pending = importView(
      JSON.stringify({ nodes: ["https://hung.example", ready], edges: [] }),
      {
        signal: controller.signal,
        onProgress: (done) => progress.push(done),
      },
    );
    await vi.waitFor(() => {
      expect(progress).toEqual([0, 1]);
    });
    controller.abort();

    const imported = await pending;
    expect(progress).toEqual([0, 1]);
    expect(imported.graph.nodes.map((node) => node.id)).toEqual([ready]);
    expect(imported.errors).toEqual([]);
  });
});
