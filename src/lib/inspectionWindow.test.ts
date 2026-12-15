import { describe, expect, it } from "vitest";
import {
  INSPECTION_DEFAULT_WIDTH,
  INSPECTION_MIN_WIDTH,
  clampInspectionWidth,
  inspectionMaxWidth,
} from "./inspectionWindow";

describe("clampInspectionWidth", () => {
  it("keeps a width inside the viewport limit", () => {
    expect(clampInspectionWidth(480, 1200)).toBe(480);
  });

  it("does not go below the minimum", () => {
    expect(clampInspectionWidth(100, 1200)).toBe(INSPECTION_MIN_WIDTH);
  });

  it("does not exceed 80 percent of the viewport", () => {
    expect(clampInspectionWidth(2000, 1000)).toBe(inspectionMaxWidth(1000));
    expect(inspectionMaxWidth(1000)).toBe(800);
  });

  it("falls back to the default width when the value is not a number", () => {
    expect(clampInspectionWidth(Number.NaN, 1200)).toBe(
      INSPECTION_DEFAULT_WIDTH,
    );
  });

  it("uses the viewport cap when it is smaller than the default", () => {
    expect(clampInspectionWidth(Number.NaN, 360)).toBe(INSPECTION_MIN_WIDTH);
  });
});
