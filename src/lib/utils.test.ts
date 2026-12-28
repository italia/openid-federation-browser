import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanEntityID, cropImage, sameEntity } from "./utils";

describe("entity id comparison", () => {
  it("ignores a single trailing slash", () => {
    expect(cleanEntityID("https://a.example/")).toBe("https://a.example");
    expect(sameEntity("https://a.example/", "https://a.example")).toBe(true);
  });

  it("does not treat a longer host as the same entity", () => {
    expect(sameEntity("https://a.example", "https://a.example.evil")).toBe(
      false,
    );
  });
});

describe("session thumbnail", () => {
  afterEach(() => vi.unstubAllGlobals());

  const stubDom = () => {
    const drawImage = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toDataURL: () => "data:cropped",
    };
    class FakeImage extends EventTarget {
      width = 1000;
      height = 500;
      set src(value: string) {
        const type = value ? "load" : "error";
        queueMicrotask(() => this.dispatchEvent(new Event(type)));
      }
    }
    vi.stubGlobal("Image", FakeImage);
    vi.stubGlobal("document", { getElementById: () => canvas });
    return { canvas, drawImage };
  };

  it("keeps the centre of the screenshot without stretching it", async () => {
    const { canvas, drawImage } = stubDom();

    await expect(cropImage("data:full", 60, 40)).resolves.toBe("data:cropped");

    expect([canvas.width, canvas.height]).toEqual([600, 200]);
    expect(drawImage.mock.calls[0].slice(1)).toEqual([
      200, 150, 600, 200, 0, 0, 600, 200,
    ]);
  });

  it("resolves without a thumbnail when there is no screenshot", async () => {
    stubDom();

    await expect(cropImage("", 60, 40)).resolves.toBe("");
  });
});
