import { describe, expect, it } from "vitest";
import { toSessionIndex } from "./session";
import { Graph } from "../graph-data/types";

const SESSION_QUOTA = 5 * 1024 * 1024;

const fatNode = (index: number) => ({
  id: `https://entity-${index}.example`,
  label: `https://entity-${index}.example`,
  fill: "#CBDFAC",
  entityType: "Leaf",
  info: {
    type: "Leaf",
    immDependants: [] as string[],
    ec: {
      entity: `https://entity-${index}.example`,
      jwt: "e".repeat(4000),
      header: { alg: "ES256", typ: "entity-statement+jwt", kid: "leaf" },
      payload: {
        iss: `https://entity-${index}.example`,
        sub: `https://entity-${index}.example`,
        iat: 1,
        exp: 2,
        metadata: {
          federation_entity: {
            organization_name: "Example",
            homepage_uri: `https://entity-${index}.example/`,
            contacts: ["ops@example.test"],
            federation_fetch_endpoint: "https://anchor.example/fetch",
            federation_list_endpoint: "https://anchor.example/list",
          },
        },
        jwks: {
          keys: [
            { kty: "EC", crv: "P-256", x: "x".repeat(43), y: "y".repeat(43) },
          ],
        },
      },
      valid: true,
      subordinates: {
        "https://anchor.example": {
          jwt: "s".repeat(2000),
          header: { alg: "ES256", typ: "entity-statement+jwt", kid: "anchor" },
          payload: {
            iss: "https://anchor.example",
            sub: `https://entity-${index}.example`,
          },
          valid: true,
        },
      },
    },
  },
});

describe("graph memory harness", () => {
  it("measures a 3500 entity graph and the sessionStorage quota", () => {
    const count = 3500;
    const nodes = Array.from({ length: count }, (_, index) => fatNode(index));
    const edges = nodes.map((node) => ({
      id: `https://anchor.example-${node.id}`,
      source: "https://anchor.example",
      target: node.id,
      label: node.id,
      subStatement: node.info.ec.subordinates["https://anchor.example"],
    }));
    const fullBytes = JSON.stringify({ nodes, edges }).length;
    const indexBytes = JSON.stringify(
      toSessionIndex({ nodes, edges } as unknown as Graph),
    ).length;

    let crossing = count;
    for (let size = 50; size <= count; size += 50) {
      const slice = JSON.stringify({
        nodes: nodes.slice(0, size),
        edges: edges.slice(0, size),
      }).length;
      if (slice > SESSION_QUOTA) {
        crossing = size;
        break;
      }
    }

    console.info(
      `graph memory: 3500 full=${fullBytes} index=${indexBytes} sessionStorage quota crossed at ${crossing} entities`,
    );

    expect(fullBytes).toBeGreaterThan(SESSION_QUOTA);
    expect(crossing).toBeLessThan(count);
    expect(indexBytes).toBeLessThan(SESSION_QUOTA);
  });
});
