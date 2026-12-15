export const DISCOVERY_CONCURRENCY = 10;

type Task<T> = () => Promise<T> | T;

// Fetches and discovery tasks each have a semaphore of this size. A task
// keeps its slot while it waits on HTTP, so the two semaphores stay separate:
// one shared semaphore would stall once every task was waiting for a fetch slot.
export const createRequestPool = (concurrency: number) => {
  if (concurrency < 1) {
    throw new Error("concurrency must be at least 1");
  }

  let active = 0;
  const waiters: Array<() => void> = [];

  const acquire = () =>
    new Promise<void>((resolve) => {
      if (active < concurrency) {
        active += 1;
        resolve();
        return;
      }
      waiters.push(() => {
        active += 1;
        resolve();
      });
    });

  const release = () => {
    active -= 1;
    const next = waiters.shift();
    if (next) next();
  };

  return async <T>(task: Task<T>): Promise<T> => {
    await acquire();
    try {
      return await task();
    } finally {
      release();
    }
  };
};

export const createSerialQueue = () => {
  let tail: Promise<void> = Promise.resolve();

  return <T>(task: Task<T>): Promise<T> => {
    const run = tail.then(task, task);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
};

const discoveryHttp = createRequestPool(DISCOVERY_CONCURRENCY);
const discoveryTasks = createRequestPool(DISCOVERY_CONCURRENCY);

export const withDiscoveryRequest = <T>(request: Task<T>): Promise<T> =>
  discoveryHttp(request);

export const withDiscoveryTask = <T>(task: Task<T>): Promise<T> =>
  discoveryTasks(task);
