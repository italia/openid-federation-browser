import { describe, expect, it } from "vitest";
import { EntityType, NodeInfo } from "./types";
import { intermediateSubordinates, setEntityType } from "./utils";

const info = (type: EntityType, immDependants: string[]): NodeInfo =>
  ({ type, immDependants }) as NodeInfo;

describe("intermediateSubordinates", () => {
  it("returns no subordinates when the entity is missing", () => {
    expect(intermediateSubordinates(undefined)).toEqual([]);
  });

  it("does not descend from a leaf or a trust anchor", () => {
    expect(
      intermediateSubordinates(
        info(EntityType.Leaf, ["https://child.example"]),
      ),
    ).toEqual([]);
    expect(
      intermediateSubordinates(
        info(EntityType.Anchor, ["https://child.example"]),
      ),
    ).toEqual([]);
  });

  it("does not descend from an intermediate with an empty subordinate list", () => {
    expect(intermediateSubordinates(info(EntityType.Intermediate, []))).toEqual(
      [],
    );
  });

  it("returns every subordinate of a federation intermediate", () => {
    expect(
      intermediateSubordinates(
        info(EntityType.Intermediate, [
          "https://leaf.example",
          "https://mid.example",
        ]),
      ),
    ).toEqual(["https://leaf.example", "https://mid.example"]);
  });
});

describe("setEntityType", () => {
  const typeOf = (fetchEndpoint?: string, authorityHints?: string[]) => {
    const node = {
      ec: {
        payload: {
          authority_hints: authorityHints,
          metadata: {
            federation_entity: { federation_fetch_endpoint: fetchEndpoint },
          },
        },
      },
    } as unknown as NodeInfo;
    setEntityType(node);
    return node.type;
  };
  const fetchEndpoint = "https://entity.example/fetch";

  it("treats an entity without a fetch endpoint as a leaf", () => {
    expect(typeOf(undefined, ["https://anchor.example"])).toBe(EntityType.Leaf);
  });

  it("treats an entity with superiors as an intermediate", () => {
    expect(typeOf(fetchEndpoint, ["https://anchor.example"])).toBe(
      EntityType.Intermediate,
    );
  });

  it("treats an entity with missing or empty authority hints as an anchor", () => {
    expect(typeOf(fetchEndpoint)).toBe(EntityType.Anchor);
    expect(typeOf(fetchEndpoint, [])).toBe(EntityType.Anchor);
  });
});
