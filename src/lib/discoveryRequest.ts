export type SearchType = "entity" | "anchor";

export interface DiscoveryTarget {
  url: string;
  searchType: SearchType;
}

export const PENDING_ADDITION_KEY = "pendingAddition";
export const TRUST_ANCHOR_URL_KEY = "trustAnchorUrl";
export const CURRENT_SESSION_KEY = "currentSession";

/** sessionStorage value when the graph topology lives in IndexedDB. */
export const SESSION_INDEX_REF = { kind: "index-ref" } as const;

/** sessionStorage value when a dump is waiting in IndexedDB. */
export const SESSION_IMPORT_REF = { kind: "import-ref" } as const;

export const isSessionIndexRef = (
  value: unknown,
): value is typeof SESSION_INDEX_REF =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "index-ref";

export const isSessionImportRef = (
  value: unknown,
): value is typeof SESSION_IMPORT_REF =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "import-ref";
const CURRENT_SESSION_NAME_KEY = "currentSessionName";

const emit = (type: string) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(type));
};

export const readDiscoveryTarget = (
  raw: string | null,
): DiscoveryTarget | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DiscoveryTarget>;
    if (typeof parsed.url !== "string" || parsed.url.length === 0) return null;
    if (parsed.searchType !== "entity" && parsed.searchType !== "anchor") {
      return null;
    }
    return { url: parsed.url, searchType: parsed.searchType };
  } catch {
    return null;
  }
};

export const hasCurrentGraph = () =>
  sessionStorage.getItem(CURRENT_SESSION_KEY) !== null;

export const beginDiscovery = (target: DiscoveryTarget) => {
  if (hasCurrentGraph()) {
    sessionStorage.setItem(PENDING_ADDITION_KEY, JSON.stringify(target));
    emit("addToGraph");
    return "append" as const;
  }

  sessionStorage.removeItem(CURRENT_SESSION_KEY);
  sessionStorage.removeItem(CURRENT_SESSION_NAME_KEY);
  sessionStorage.removeItem(PENDING_ADDITION_KEY);
  sessionStorage.setItem(TRUST_ANCHOR_URL_KEY, JSON.stringify(target));
  emit("trustAnchorUrl");
  return "replace" as const;
};

export const claimPendingAddition = (): DiscoveryTarget | null => {
  const raw = sessionStorage.getItem(PENDING_ADDITION_KEY);
  if (raw === null) return null;
  sessionStorage.removeItem(PENDING_ADDITION_KEY);
  return readDiscoveryTarget(raw);
};

export const publishCurrentSession = () => {
  sessionStorage.removeItem(PENDING_ADDITION_KEY);
  emit("currentSession");
};
