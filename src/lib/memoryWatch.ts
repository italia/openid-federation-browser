export const PRIMARY_BYTE_LIMIT = 32 * 1024 * 1024;
export const HEAP_FRACTION = 0.5;
export const GROWTH_SAMPLES = 3;
export const MEMORY_SAMPLE_MS = 2000;

export interface MemorySample {
  bytes: number;
  open: number;
  heapUsed?: number;
  heapLimit?: number;
}

export type WatchAction = "ok" | "release" | "dialog";

export const isDisproportionate = (sample: MemorySample): boolean => {
  if (sample.bytes > PRIMARY_BYTE_LIMIT) return true;
  return (
    sample.heapUsed !== undefined &&
    sample.heapLimit !== undefined &&
    sample.heapLimit > 0 &&
    sample.heapUsed > sample.heapLimit * HEAP_FRACTION
  );
};

/** Bytes rose while the set of open resources did not. */
export const isUnexplainedGrowth = (
  history: readonly MemorySample[],
): boolean => {
  const window = history.slice(-GROWTH_SAMPLES);
  if (window.length < GROWTH_SAMPLES) return false;
  const openAtStart = window[0].open;
  return window.every((sample, index) => {
    if (sample.open > openAtStart) return false;
    if (index === 0) return true;
    return sample.bytes > window[index - 1].bytes;
  });
};

export const watchAction = (
  history: readonly MemorySample[],
  releasedForGrowth: boolean,
): WatchAction => {
  const current = history[history.length - 1];
  if (!current) return "ok";
  if (isDisproportionate(current)) return "dialog";
  if (!isUnexplainedGrowth(history)) return "ok";
  return releasedForGrowth ? "dialog" : "release";
};

/** A paused or blocked run stays held until the user unlocks discovery. */
export const discoveryHeld = (
  blocked: boolean,
  paused: boolean,
  unlocked: boolean,
): boolean => !unlocked && (blocked || paused);

export const mayEnqueueDiscovery = (
  blocked: boolean,
  unlocked = false,
): boolean => !discoveryHeld(blocked, false, unlocked);

export const readHeap = (): Pick<MemorySample, "heapUsed" | "heapLimit"> => {
  const memory = (
    performance as Performance & {
      memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number };
    }
  ).memory;
  if (
    !memory ||
    memory.usedJSHeapSize === undefined ||
    memory.jsHeapSizeLimit === undefined
  ) {
    return {};
  }
  return {
    heapUsed: memory.usedJSHeapSize,
    heapLimit: memory.jsHeapSizeLimit,
  };
};
