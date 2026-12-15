import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { LoggedError, LoggedErrorInput, loggedFromDetailLine } from "./errors";

const STORAGE_KEY = "ofb.errorLog";
const SUPPRESS_KEY = "ofb.suppressErrorDialog";
const MAX_ERRORS = 100;
const MAX_DETAIL = 8000;
const DEDUPE_WINDOW_MS = 750;

const clip = (value: string) =>
  value.length > MAX_DETAIL ? `${value.slice(0, MAX_DETAIL)}\n…` : value;

const createId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now()}-${Math.random().toString(16).slice(2)}`;

const isLoggedError = (value: unknown): value is LoggedError => {
  if (!value || typeof value !== "object") return false;
  const entry = value as LoggedError;
  return (
    typeof entry.id === "string" &&
    typeof entry.at === "number" &&
    (entry.source === "discovery" ||
      entry.source === "fetch" ||
      entry.source === "import") &&
    typeof entry.message === "string" &&
    typeof entry.detail === "string" &&
    (entry.entity === undefined || typeof entry.entity === "string")
  );
};

const readLog = (): LoggedError[] => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isLoggedError).slice(0, MAX_ERRORS);
  } catch {
    return [];
  }
};

const readDialogSuppressed = () => {
  try {
    return sessionStorage.getItem(SUPPRESS_KEY) === "1";
  } catch {
    return false;
  }
};

const writeDialogSuppressed = (value: boolean) => {
  try {
    if (value) sessionStorage.setItem(SUPPRESS_KEY, "1");
    else sessionStorage.removeItem(SUPPRESS_KEY);
  } catch {
    /* storage unavailable */
  }
};

type ErrorLogValue = {
  errors: LoggedError[];
  record: (entries: LoggedErrorInput[]) => void;
  recordLines: (lines: string[] | undefined) => void;
  clear: () => void;
  dialogSuppressed: boolean;
  setDialogSuppressed: (value: boolean) => void;
};

const ErrorLogContext = createContext<ErrorLogValue | undefined>(undefined);

export const ErrorLogProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [errors, setErrors] = useState<LoggedError[]>(readLog);
  const [dialogSuppressed, setDialogSuppressedState] =
    useState(readDialogSuppressed);

  const record = useCallback((entries: LoggedErrorInput[]) => {
    if (entries.length === 0) return;
    const at = Date.now();

    setErrors((current) => {
      const accepted: LoggedError[] = [];

      entries.forEach((entry) => {
        const candidate: LoggedError = {
          id: createId(),
          at,
          source: entry.source,
          entity: entry.entity,
          message: entry.message,
          detail: clip(entry.detail || entry.message),
        };
        const duplicate = [...accepted, ...current].some(
          (existing) =>
            existing.source === candidate.source &&
            existing.entity === candidate.entity &&
            existing.message === candidate.message &&
            candidate.at - existing.at < DEDUPE_WINDOW_MS &&
            candidate.at >= existing.at,
        );
        if (!duplicate) accepted.push(candidate);
      });

      if (accepted.length === 0) return current;
      return [...accepted, ...current].slice(0, MAX_ERRORS);
    });
  }, []);

  const recordLines = useCallback(
    (lines: string[] | undefined) => {
      if (!lines || lines.length === 0) return;
      record(lines.map(loggedFromDetailLine));
    },
    [record],
  );

  const clear = useCallback(() => setErrors([]), []);

  const setDialogSuppressed = useCallback((value: boolean) => {
    writeDialogSuppressed(value);
    setDialogSuppressedState(value);
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(errors));
    } catch {
      /* storage full or unavailable */
    }
  }, [errors]);

  return (
    <ErrorLogContext.Provider
      value={{
        errors,
        record,
        recordLines,
        clear,
        dialogSuppressed,
        setDialogSuppressed,
      }}
    >
      {children}
    </ErrorLogContext.Provider>
  );
};

export const useErrorLog = () => {
  const value = useContext(ErrorLogContext);
  if (!value) {
    throw new Error("useErrorLog must be used within ErrorLogProvider");
  }
  return value;
};
