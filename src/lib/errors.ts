import axios from "axios";

export type ErrorSource = "discovery" | "fetch" | "import" | "update";

export interface LoggedErrorInput {
  source: ErrorSource;
  entity?: string;
  message: string;
  detail?: string;
}

export interface LoggedError {
  id: string;
  at: number;
  source: ErrorSource;
  entity?: string;
  message: string;
  detail: string;
}

/** Upper bound of the message queue. The dashboard can set a lower limit. */
export const MAX_LOGGED_ERRORS = 12_000;

/** Smallest queue the dashboard accepts. */
export const MIN_MESSAGE_QUEUE_SIZE = 1;

export const clampMessageQueueSize = (value: number): number => {
  if (!Number.isFinite(value)) return MAX_LOGGED_ERRORS;
  const whole = Math.trunc(value);
  if (whole < MIN_MESSAGE_QUEUE_SIZE) return MIN_MESSAGE_QUEUE_SIZE;
  if (whole > MAX_LOGGED_ERRORS) return MAX_LOGGED_ERRORS;
  return whole;
};

/**
 * Keeps the earliest entries and drops the later ones past `limit`.
 * First in, last out: a message that arrived earlier is discarded only after
 * every message that arrived after it.
 */
export const retainFilo = <T extends { id: string; ord: number; seq: number }>(
  entries: readonly T[],
  limit: number,
): T[] => {
  const cap = Math.max(0, Math.trunc(limit));
  if (entries.length <= cap) return [...entries];
  const keep = new Set(
    [...entries]
      .sort((left, right) => left.ord - right.ord || left.seq - right.seq)
      .slice(0, cap)
      .map((entry) => entry.id),
  );
  return entries.filter((entry) => keep.has(entry.id));
};

const MINUTE_MS = 60_000;
const SECOND_MS = 1_000;

/** Inclusive range. An empty bound is open. A value without seconds covers that minute. */
export const messageInTimeRange = (
  at: number,
  from: string,
  to: string,
): boolean => {
  if (from !== "") {
    const start = Date.parse(from);
    if (Number.isFinite(start) && at < start) return false;
  }
  if (to !== "") {
    const start = Date.parse(to);
    if (Number.isFinite(start)) {
      const span = /T\d{2}:\d{2}:\d{2}/.test(to) ? SECOND_MS : MINUTE_MS;
      if (at >= start + span) return false;
    }
  }
  return true;
};

/** Previous sessionStorage key, read once and moved into IndexedDB. */
export const LEGACY_ERROR_LOG_KEY = "ofb.errorLog";

export const isLoggedError = (value: unknown): value is LoggedError => {
  if (!value || typeof value !== "object") return false;
  const entry = value as LoggedError;
  return (
    typeof entry.id === "string" &&
    typeof entry.at === "number" &&
    (entry.source === "discovery" ||
      entry.source === "fetch" ||
      entry.source === "import" ||
      entry.source === "update") &&
    typeof entry.message === "string" &&
    typeof entry.detail === "string" &&
    (entry.entity === undefined || typeof entry.entity === "string")
  );
};

export const readLegacyErrorLog = (): LoggedError[] => {
  try {
    const raw = sessionStorage.getItem(LEGACY_ERROR_LOG_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isLoggedError).slice(0, MAX_LOGGED_ERRORS);
  } catch {
    return [];
  }
};

export type ModalErrorHandler = (
  details?: string[],
  logged?: LoggedErrorInput[],
) => void;

const bodyText = (data: unknown): string | undefined => {
  if (data == null || data === "") return undefined;
  if (typeof data === "string") return data;
  try {
    return JSON.stringify(data, null, 2);
  } catch {
    return String(data);
  }
};

const errorDescription = (data: unknown): string | undefined => {
  if (!data || typeof data !== "object") return undefined;
  const description = (data as { error_description?: unknown })
    .error_description;
  return typeof description === "string" && description.trim() !== ""
    ? description
    : undefined;
};

export const describeError = (
  error: unknown,
): { message: string; detail: string } => {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const statusText = error.response?.statusText;
    const url = error.config?.url;
    const body = bodyText(error.response?.data);
    const message =
      errorDescription(error.response?.data) ||
      error.message ||
      statusText ||
      "Request failed";

    const lines = [
      status != null
        ? `HTTP ${status}${statusText ? ` ${statusText}` : ""}`
        : undefined,
      url ? `URL: ${url}` : undefined,
      error.code ? `Code: ${error.code}` : undefined,
      body ? `Response:\n${body}` : undefined,
      error.stack,
    ].filter((line): line is string => Boolean(line));

    return { message, detail: lines.join("\n") };
  }

  if (error instanceof Error) {
    return {
      message: error.message || "Unknown error",
      detail: error.stack || error.message || "Unknown error",
    };
  }

  const message = String(error);
  return { message, detail: message };
};

export const isStorageQuotaError = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const name = (error as { name?: unknown }).name;
  const code = (error as { code?: unknown }).code;
  return (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    code === 22 ||
    code === 1014
  );
};

export const loggedFromThrown = (
  source: ErrorSource,
  error: unknown,
  entity?: string,
): LoggedErrorInput => {
  const described = describeError(error);
  return {
    source,
    entity,
    message: described.message,
    detail: described.detail,
  };
};

export const loggedFromDetailLine = (line: string): LoggedErrorInput => {
  const splitAt = line.indexOf(" - ");
  if (splitAt <= 0) {
    return { source: "discovery", message: line, detail: line };
  }

  return {
    source: "discovery",
    entity: line.slice(0, splitAt),
    message: line.slice(splitAt + 3) || line,
    detail: line,
  };
};
