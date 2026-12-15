import { afterEach, describe, expect, it } from "vitest";
import {
  beginDiscovery,
  claimPendingAddition,
  CURRENT_SESSION_KEY,
  PENDING_ADDITION_KEY,
  publishCurrentSession,
  TRUST_ANCHOR_URL_KEY,
} from "./discoveryRequest";

const installBrowser = () => {
  const memory = new Map<string, string>();
  const events: string[] = [];
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
    },
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      dispatchEvent: (event: Event) => {
        events.push(event.type);
        return true;
      },
    },
  });
  return { memory, events };
};

describe("discovery requests", () => {
  let installed: ReturnType<typeof installBrowser>;

  afterEach(() => {
    Reflect.deleteProperty(globalThis, "sessionStorage");
    Reflect.deleteProperty(globalThis, "window");
  });

  it("starts a fresh graph when nothing is stored", () => {
    installed = installBrowser();
    const mode = beginDiscovery({
      url: "https://anchor.example",
      searchType: "anchor",
    });

    expect(mode).toBe("replace");
    expect(installed.events).toEqual(["trustAnchorUrl"]);
    expect(
      JSON.parse(installed.memory.get(TRUST_ANCHOR_URL_KEY) || ""),
    ).toEqual({ url: "https://anchor.example", searchType: "anchor" });
    expect(installed.memory.has(CURRENT_SESSION_KEY)).toBe(false);
  });

  it("keeps the current graph when one is already stored", () => {
    installed = installBrowser();
    installed.memory.set(
      CURRENT_SESSION_KEY,
      JSON.stringify({ nodes: ["https://anchor.example"], edges: [] }),
    );
    installed.memory.set("currentSessionName", "session-kept");

    const mode = beginDiscovery({
      url: "https://entity.example",
      searchType: "entity",
    });

    expect(mode).toBe("append");
    expect(installed.events).toEqual(["addToGraph"]);
    expect(installed.memory.get(CURRENT_SESSION_KEY)).toContain(
      "https://anchor.example",
    );
    expect(installed.memory.get("currentSessionName")).toBe("session-kept");
    expect(installed.memory.has(TRUST_ANCHOR_URL_KEY)).toBe(false);
    expect(claimPendingAddition()).toEqual({
      url: "https://entity.example",
      searchType: "entity",
    });
    expect(installed.memory.has(PENDING_ADDITION_KEY)).toBe(false);
  });

  it("drops a pending addition when a saved session is published", () => {
    installed = installBrowser();
    installed.memory.set(
      PENDING_ADDITION_KEY,
      JSON.stringify({ url: "https://entity.example", searchType: "entity" }),
    );

    publishCurrentSession();

    expect(installed.events).toEqual(["currentSession"]);
    expect(installed.memory.has(PENDING_ADDITION_KEY)).toBe(false);
    expect(claimPendingAddition()).toBeNull();
  });
});
