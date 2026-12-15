import { entityStore } from "./entity-store";

export interface PageMeter {
  entities: number;
  bytes: number;
}

const listeners = new Set<() => void>();

let meter: PageMeter = { entities: 0, bytes: 0 };

const commit = (next: PageMeter) => {
  if (next.entities === meter.entities && next.bytes === meter.bytes) return;
  meter = next;
  listeners.forEach((listener) => listener());
};

const primaryBytes = () => Math.max(0, entityStore.account().bytes);

/** Entities in the current view, and bytes still held in primary memory. */
export const setLoadedEntities = (entities: number) => {
  const count =
    Number.isFinite(entities) && entities > 0 ? Math.floor(entities) : 0;
  commit({ entities: count, bytes: primaryBytes() });
};

export const refreshPageMeter = () => {
  commit({ entities: meter.entities, bytes: primaryBytes() });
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
  const unit = size < 1024 * 1024 ? "KB" : "MB";
  const value = size / (unit === "KB" ? 1024 : 1024 * 1024);
  const digits = value < 10 ? 1 : 0;
  return `${format(value, digits)} ${unit}`;
};
