import axios from "axios";
import { afterEach, describe, expect, it } from "vitest";
import {
  describeError,
  isLoggedError,
  isStorageQuotaError,
  LEGACY_ERROR_LOG_KEY,
  loggedFromDetailLine,
  messageInTimeRange,
  readLegacyErrorLog,
  retainFilo,
} from "./errors";

describe("describeError", () => {
  it("keeps status, url and response body for an HTTP failure", () => {
    const config = {
      url: "https://rp.example/.well-known/openid-federation",
      headers: new axios.AxiosHeaders(),
    };
    const error = new axios.AxiosError(
      "Request failed with status code 404",
      "ERR_BAD_REQUEST",
      config,
      null,
      {
        status: 404,
        statusText: "Not Found",
        headers: {},
        config,
        data: {
          error: "not_found",
          error_description: "Unknown entity",
        },
      },
    );

    const described = describeError(error);

    expect(described.message).toBe("Unknown entity");
    expect(described.detail).toContain("HTTP 404 Not Found");
    expect(described.detail).toContain(
      "https://rp.example/.well-known/openid-federation",
    );
    expect(described.detail).toContain("ERR_BAD_REQUEST");
    expect(described.detail).toContain("not_found");
  });

  it("keeps the stack of a plain error", () => {
    const error = new Error("Invalid subordinate list response");
    const described = describeError(error);

    expect(described.message).toBe("Invalid subordinate list response");
    expect(described.detail).toContain("Invalid subordinate list response");
  });

  it("recognizes a storage quota failure", () => {
    expect(
      isStorageQuotaError(new DOMException("quota", "QuotaExceededError")),
    ).toBe(true);
    expect(
      isStorageQuotaError({ name: "NS_ERROR_DOM_QUOTA_REACHED", code: 1014 }),
    ).toBe(true);
    expect(isStorageQuotaError(new Error("Not a valid JSON"))).toBe(false);
  });

  it("splits an entity dialog line into entity and message", () => {
    expect(
      loggedFromDetailLine("https://rp.example - Network Error"),
    ).toMatchObject({
      source: "discovery",
      entity: "https://rp.example",
      message: "Network Error",
    });
  });
});

describe("isLoggedError", () => {
  const entry = {
    id: "1",
    at: 10,
    entity: "https://rp.example",
    message: "Entity added",
    detail: "Entity added",
  };

  it("accepts an update message and rejects an unknown source", () => {
    expect(isLoggedError({ ...entry, source: "update" })).toBe(true);
    expect(isLoggedError({ ...entry, source: "delta" })).toBe(false);
  });
});

describe("readLegacyErrorLog", () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "sessionStorage");
  });

  it("returns an empty list when session storage is missing", () => {
    expect(readLegacyErrorLog()).toEqual([]);
  });

  it("reads stored errors and drops malformed rows", () => {
    const memory = new Map<string, string>();
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => memory.get(key) ?? null,
      },
    });
    const valid = {
      id: "1",
      at: 10,
      source: "fetch",
      entity: "https://rp.example",
      message: "no",
      detail: "no",
    };
    memory.set(LEGACY_ERROR_LOG_KEY, JSON.stringify([valid, { id: "bad" }]));

    expect(readLegacyErrorLog()).toEqual([valid]);
  });
});

describe("messageInTimeRange", () => {
  const at = new Date("2026-06-15T12:30:30").getTime();

  it("accepts a message inside the selected minute", () => {
    expect(messageInTimeRange(at, "2026-06-15T12:30", "2026-06-15T12:30")).toBe(
      true,
    );
  });

  it("rejects a message before the start", () => {
    expect(messageInTimeRange(at, "2026-06-15T12:31", "")).toBe(false);
  });

  it("rejects a message after the selected minute", () => {
    expect(messageInTimeRange(at, "", "2026-06-15T12:29")).toBe(false);
  });

  it("keeps every message when the range is empty", () => {
    expect(messageInTimeRange(at, "", "")).toBe(true);
  });
});

describe("retainFilo", () => {
  it("keeps the earliest records and drops the later ones", () => {
    const entries = [
      { id: "new", ord: 3, seq: 9 },
      { id: "old", ord: 1, seq: 1 },
      { id: "mid", ord: 2, seq: 2 },
    ];

    expect(retainFilo(entries, 2).map((entry) => entry.id)).toEqual([
      "old",
      "mid",
    ]);
  });
});
