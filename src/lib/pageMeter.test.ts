import { describe, expect, it, afterEach } from "vitest";
import { DatabaseAccount } from "./entity-store";
import {
  formatByteSize,
  getPageMeter,
  refreshDatabase,
  setDatabaseAccount,
  setLoadedEntities,
  subscribePageMeter,
} from "./pageMeter";

const format = (value: number, digits: number) =>
  new Intl.NumberFormat("en", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value);

const database = (entities: number, bytes = 0): DatabaseAccount => ({
  entities,
  statements: 0,
  nodes: 0,
  edges: 0,
  snapshotNodes: 0,
  snapshotEdges: 0,
  sessions: 0,
  errors: 0,
  bytes,
  quota: 0,
});

describe("page meter", () => {
  afterEach(() => {
    setLoadedEntities(0);
    setDatabaseAccount(null);
  });

  it("publishes the loaded entity count once per change", () => {
    const seen: number[] = [];
    const stop = subscribePageMeter(() => {
      seen.push(getPageMeter().entities);
    });
    setLoadedEntities(4);
    setLoadedEntities(4);
    setLoadedEntities(7.9);
    stop();
    expect(seen).toEqual([4, 7]);
    expect(getPageMeter()).toEqual({ entities: 7, bytes: 0, database: null });
  });

  it("publishes database statistics once per change and keeps them with the view", () => {
    const seen: number[] = [];
    const stop = subscribePageMeter(() => {
      seen.push(getPageMeter().database?.entities ?? -1);
    });
    setDatabaseAccount(database(2, 100));
    setDatabaseAccount(database(2, 100));
    setDatabaseAccount(database(3, 100));
    stop();
    setLoadedEntities(5);
    expect(seen).toEqual([2, 3]);
    expect(getPageMeter()).toEqual({
      entities: 5,
      bytes: 0,
      database: database(3, 100),
    });
  });

  it("clears database statistics when storage is unavailable", async () => {
    setDatabaseAccount(database(1, 10));
    await refreshDatabase();
    expect(getPageMeter().database).toBeNull();
  });

  it("formats primary memory in bytes, KB and MB", () => {
    expect(formatByteSize(0, format)).toBe("0 B");
    expect(formatByteSize(512, format)).toBe("512 B");
    expect(formatByteSize(1536, format)).toBe("1.5 KB");
    expect(formatByteSize(10 * 1024, format)).toBe("10 KB");
    expect(formatByteSize(1.5 * 1024 * 1024, format)).toBe("1.5 MB");
    expect(formatByteSize(12 * 1024 * 1024, format)).toBe("12 MB");
    expect(formatByteSize(1.5 * 1024 * 1024 * 1024, format)).toBe("1.5 GB");
    expect(formatByteSize(12 * 1024 * 1024 * 1024, format)).toBe("12 GB");
  });
});
