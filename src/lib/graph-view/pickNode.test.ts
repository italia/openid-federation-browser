import { describe, expect, it } from "vitest";
import { pickClickedNode, ScreenDisk } from "./pickNode";

const disks = (entries: [string, ScreenDisk][]) => new Map(entries);

describe("pickClickedNode", () => {
  it("keeps the disk under the pointer when a farther ring is also hit", () => {
    const picked = pickClickedNode(
      ["neighbor", "target"],
      disks([
        ["target", { x: 100, y: 100, r: 12 }],
        ["neighbor", { x: 130, y: 100, r: 12 }],
      ]),
      108,
      100,
    );
    expect(picked).toBe("target");
  });

  it("picks the closer center when the pointer is inside two disks", () => {
    const picked = pickClickedNode(
      ["a", "b"],
      disks([
        ["a", { x: 0, y: 0, r: 20 }],
        ["b", { x: 10, y: 0, r: 20 }],
      ]),
      8,
      0,
    );
    expect(picked).toBe("b");
  });

  it("uses the nearest hit when the pointer is outside every disk", () => {
    const picked = pickClickedNode(
      ["far", "label"],
      disks([
        ["far", { x: 0, y: 0, r: 8 }],
        ["label", { x: 40, y: 0, r: 8 }],
      ]),
      40,
      20,
    );
    expect(picked).toBe("label");
  });

  it("falls back to the first hit when nothing is projected", () => {
    expect(pickClickedNode(["only"], new Map(), 0, 0)).toBe("only");
  });
});
