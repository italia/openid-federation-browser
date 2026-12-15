import axios from "axios";
import { generateKeyPair, exportJWK, SignJWT, JWTPayload } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EntityType } from "./types";
import { Graph, GraphEdge, GraphNode } from "../graph-data/types";
import {
  discoverNode,
  evaluateTrustChain,
  importView,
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

  it("does not fetch a subordinate statement for a prefix lookalike", async () => {
    await mockChild(["https://anchor.example.evil"]);
    await discoverNode(childEntity, anchorGraph());

    const urls = vi.mocked(axios.get).mock.calls.map((call) => String(call[0]));
    expect(urls.some((url) => url.includes("/fetch"))).toBe(false);
  });

  it("fetches a subordinate statement when the authority hint matches ignoring a trailing slash", async () => {
    await mockChild(["https://anchor.example/"]);
    await discoverNode(childEntity, anchorGraph());

    const urls = vi.mocked(axios.get).mock.calls.map((call) => String(call[0]));
    expect(
      urls.some((url) => url.startsWith("https://anchor.example/fetch?sub=")),
    ).toBe(true);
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
