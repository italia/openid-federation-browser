import { describe, expect, it } from "vitest";
import {
  mayEnqueueDiscovery,
  MemorySample,
  PRIMARY_BYTE_LIMIT,
  watchAction,
} from "./memoryWatch";

const sample = (bytes: number, open = 0): MemorySample => ({ bytes, open });

describe("watchAction", () => {
  it("asks to release when bytes grow and no new resource was opened", () => {
    const history = [sample(10), sample(20), sample(30)];
    expect(watchAction(history, false)).toBe("release");
  });

  it("opens the dialog when growth continues after a release", () => {
    const history = [sample(20), sample(30), sample(40)];
    expect(watchAction(history, true)).toBe("dialog");
  });

  it("ignores growth that comes from opening a resource", () => {
    const history = [sample(10, 0), sample(20, 1), sample(30, 1)];
    expect(watchAction(history, false)).toBe("ok");
  });

  it("opens the dialog when primary payloads pass 32 MB", () => {
    expect(watchAction([sample(PRIMARY_BYTE_LIMIT + 1)], false)).toBe("dialog");
  });

  it("opens the dialog when the heap is past half the limit", () => {
    const history: MemorySample[] = [
      { bytes: 10, open: 0, heapUsed: 80, heapLimit: 100 },
    ];
    expect(watchAction(history, false)).toBe("dialog");
  });
});

describe("mayEnqueueDiscovery", () => {
  it("refuses discovery while memory use is blocked", () => {
    expect(mayEnqueueDiscovery(true)).toBe(false);
    expect(mayEnqueueDiscovery(false)).toBe(true);
  });
});
