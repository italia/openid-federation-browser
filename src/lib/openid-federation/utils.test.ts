import { describe, expect, it } from "vitest";
import { EntityType, NodeInfo } from "./types";
import { intermediateSubordinates } from "./utils";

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
