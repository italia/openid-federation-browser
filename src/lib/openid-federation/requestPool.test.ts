import { describe, expect, it, vi } from "vitest";
import { createRequestPool, DISCOVERY_CONCURRENCY } from "./requestPool";

describe("createRequestPool", () => {
  it("runs at most 10 tasks and starts the next when one settles", async () => {
    const pool = createRequestPool(DISCOVERY_CONCURRENCY);
    let inFlight = 0;
    let maxInFlight = 0;
    let release: Array<() => void> = [];

    const tasks = Array.from({ length: 12 }, (_, index) =>
      pool(async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise<void>((resolve) => {
          release.push(resolve);
        });
        inFlight -= 1;
        return index;
      }),
    );

    await vi.waitFor(() => {
      expect(release).toHaveLength(DISCOVERY_CONCURRENCY);
    });
    expect(inFlight).toBe(DISCOVERY_CONCURRENCY);
    expect(maxInFlight).toBe(DISCOVERY_CONCURRENCY);

    const finished = release[0];
    release = release.slice(1);
    finished();

    await vi.waitFor(() => {
      expect(release).toHaveLength(DISCOVERY_CONCURRENCY);
    });
    expect(inFlight).toBe(DISCOVERY_CONCURRENCY);
    expect(maxInFlight).toBe(DISCOVERY_CONCURRENCY);

    let released = 1;
    while (released < 12) {
      await vi.waitFor(() => {
        expect(release.length).toBeGreaterThan(0);
      });
      release.shift()?.();
      released += 1;
    }
    await expect(Promise.all(tasks)).resolves.toHaveLength(12);
    expect(maxInFlight).toBe(DISCOVERY_CONCURRENCY);
  });
});
