import { DatabaseAccount, entityStore } from "./entity-store";

export interface PageMeter {
  entities: number;
  bytes: number;
  database: DatabaseAccount | null;
}

/** How often the footer re-reads IndexedDB. */
export const DB_SAMPLE_MS = 2000;

const listeners = new Set<() => void>();

let meter: PageMeter = { entities: 0, bytes: 0, database: null };
let reading: Promise<void> | undefined;

const sameDatabase = (
  left: DatabaseAccount | null,
  right: DatabaseAccount | null,
) => {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.entities === right.entities &&
    left.statements === right.statements &&
    left.nodes === right.nodes &&
    left.edges === right.edges &&
    left.snapshotNodes === right.snapshotNodes &&
    left.snapshotEdges === right.snapshotEdges &&
    left.sessions === right.sessions &&
    left.errors === right.errors &&
    left.bytes === right.bytes &&
    left.quota === right.quota
  );
};

const commit = (next: PageMeter) => {
  if (
    next.entities === meter.entities &&
    next.bytes === meter.bytes &&
    sameDatabase(next.database, meter.database)
  )
    return;
  meter = next;
  listeners.forEach((listener) => listener());
};

const primaryBytes = () => Math.max(0, entityStore.account().bytes);

/** Entities in the current view, and bytes still held in primary memory. */
export const setLoadedEntities = (entities: number) => {
  const count =
    Number.isFinite(entities) && entities > 0 ? Math.floor(entities) : 0;
  commit({ entities: count, bytes: primaryBytes(), database: meter.database });
};

export const refreshPageMeter = () => {
  commit({
    entities: meter.entities,
    bytes: primaryBytes(),
    database: meter.database,
  });
};

export const setDatabaseAccount = (database: DatabaseAccount | null) => {
  commit({ entities: meter.entities, bytes: meter.bytes, database });
};

/** Re-read IndexedDB counts and the origin storage estimate. */
export const refreshDatabase = (): Promise<void> => {
  if (reading) return reading;
  const run = async () => {
    try {
      setDatabaseAccount(await entityStore.statistics());
    } catch {
      // A failed read keeps the last figures on screen.
    }
  };
  reading = run().finally(() => {
    reading = undefined;
  });
  return reading;
};

export const getPageMeter = () => meter;

export const subscribePageMeter = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const formatByteSize = (
  bytes: number,
  format: (value: number, digits: number) => string,
): string => {
  const size = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (size < 1024) return `${format(size, 0)} B`;
  let value = size / 1024;
  let unit: "KB" | "MB" | "GB" = "KB";
  if (value >= 1024) {
    value /= 1024;
    unit = "MB";
  }
  if (value >= 1024) {
    value /= 1024;
    unit = "GB";
  }
  const digits = value < 10 ? 1 : 0;
  return `${format(value, digits)} ${unit}`;
};
