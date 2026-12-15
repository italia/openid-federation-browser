import { describe, expect, it, afterEach } from "vitest";
import {
  formatByteSize,
  getPageMeter,
  setLoadedEntities,
  subscribePageMeter,
} from "./pageMeter";

const format = (value: number, digits: number) =>
  new Intl.NumberFormat("en", {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value);

describe("page meter", () => {
  afterEach(() => {
    setLoadedEntities(0);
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
    expect(getPageMeter()).toEqual({ entities: 7, bytes: 0 });
  });

  it("formats primary memory in bytes, KB and MB", () => {
    expect(formatByteSize(0, format)).toBe("0 B");
    expect(formatByteSize(512, format)).toBe("512 B");
    expect(formatByteSize(1536, format)).toBe("1.5 KB");
    expect(formatByteSize(10 * 1024, format)).toBe("10 KB");
    expect(formatByteSize(1.5 * 1024 * 1024, format)).toBe("1.5 MB");
    expect(formatByteSize(12 * 1024 * 1024, format)).toBe("12 MB");
  });
});
