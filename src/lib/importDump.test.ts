import { afterEach, describe, expect, it, vi } from "vitest";
import { CURRENT_SESSION_KEY } from "./discoveryRequest";
import { entityStore } from "./entity-store";
import { stageImportedDump } from "./utils";

const installBrowser = () => {
  const memory = new Map<string, string>();
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  };
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: storage,
  });
  return { memory, storage };
};

describe("stageImportedDump", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(globalThis, "sessionStorage");
  });

  it("keeps the dump out of sessionStorage", async () => {
    const { memory } = installBrowser();
    const dump = new Blob(['{"nodes":["https://anchor.example"]}']);
    const put = vi
      .spyOn(entityStore, "putPendingImport")
      .mockResolvedValue(undefined);

    await stageImportedDump(dump);

    expect(put).toHaveBeenCalledWith(dump);
    expect(memory.get(CURRENT_SESSION_KEY)).toBe(
      JSON.stringify({ kind: "import-ref" }),
    );
    expect(memory.get(CURRENT_SESSION_KEY)).not.toContain("anchor.example");
  });

  it("removes the stored dump when sessionStorage rejects the pointer", async () => {
    const { storage } = installBrowser();
    vi.spyOn(entityStore, "putPendingImport").mockResolvedValue(undefined);
    const clear = vi
      .spyOn(entityStore, "clearPendingImport")
      .mockResolvedValue(undefined);
    storage.setItem = () => {
      throw new DOMException(
        "Setting the value of 'currentSession' exceeded the quota.",
        "QuotaExceededError",
      );
    };

    await expect(stageImportedDump(new Blob(["{}"]))).rejects.toMatchObject({
      name: "QuotaExceededError",
    });
    expect(clear).toHaveBeenCalledOnce();
  });
});
