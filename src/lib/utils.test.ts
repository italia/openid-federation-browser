import { describe, expect, it } from "vitest";
import { cleanEntityID, sameEntity } from "./utils";

describe("entity id comparison", () => {
  it("ignores a single trailing slash", () => {
    expect(cleanEntityID("https://a.example/")).toBe("https://a.example");
    expect(sameEntity("https://a.example/", "https://a.example")).toBe(true);
  });

  it("does not treat a longer host as the same entity", () => {
    expect(sameEntity("https://a.example", "https://a.example.evil")).toBe(
      false,
    );
  });
});
