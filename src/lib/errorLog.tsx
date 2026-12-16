import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { entityStore } from "./entity-store";
import {
  clampMessageQueueSize,
  LEGACY_ERROR_LOG_KEY,
  LoggedError,
  LoggedErrorInput,
  loggedFromDetailLine,
  MAX_LOGGED_ERRORS,
  readLegacyErrorLog,
} from "./errors";

const SUPPRESS_KEY = "ofb.suppressErrorDialog";
const QUEUE_SIZE_KEY = "ofb.messageQueueSize";
const MAX_DETAIL = 8000;
const DEDUPE_WINDOW_MS = 750;

const clip = (value: string) =>
  value.length > MAX_DETAIL ? `${value.slice(0, MAX_DETAIL)}\n…` : value;

const createId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now()}-${Math.random().toString(16).slice(2)}`;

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

const readQueueSize = () => {
  try {
    const raw = localStorage.getItem(QUEUE_SIZE_KEY);
    if (raw == null || raw === "") return MAX_LOGGED_ERRORS;
    return clampMessageQueueSize(Number(raw));
  } catch {
    return MAX_LOGGED_ERRORS;
  }
};

const writeQueueSize = (value: number) => {
  try {
    localStorage.setItem(QUEUE_SIZE_KEY, String(value));
  } catch {
    /* storage unavailable */
  }
};

const dropLegacyLog = () => {
  try {
    sessionStorage.removeItem(LEGACY_ERROR_LOG_KEY);
  } catch {
    /* storage unavailable */
  }
};

type ErrorLogValue = {
  count: number;
  revision: number;
  load: () => Promise<LoggedError[]>;
  record: (entries: LoggedErrorInput[]) => void;
  recordLines: (lines: string[] | undefined) => void;
  clear: () => void;
  dialogSuppressed: boolean;
  setDialogSuppressed: (value: boolean) => void;
  queueSize: number;
  setQueueSize: (value: number) => void;
};

const ErrorLogContext = createContext<ErrorLogValue | undefined>(undefined);

export const ErrorLogProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [count, setCount] = useState(0);
  const [revision, setRevision] = useState(0);
  const [dialogSuppressed, setDialogSuppressedState] =
    useState(readDialogSuppressed);
  const [queueSize, setQueueSizeState] = useState(readQueueSize);
  const queueSizeRef = useRef(queueSize);
  const recent = useRef<LoggedError[]>([]);

  const publish = useCallback((total: number) => {
    setCount(total);
    setRevision((current) => current + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const legacy = readLegacyErrorLog();
    const cap = queueSizeRef.current;
    const ready = (
      legacy.length > 0
        ? entityStore.appendErrors(legacy, cap).then(() => {
            dropLegacyLog();
          })
        : entityStore.trimErrors(cap)
    ).then(() => entityStore.countErrors());

    ready
      .then((total) => {
        if (!cancelled) publish(total);
      })
      .catch(() => {
        /* keep the last count when the database is unavailable */
      });

    return () => {
      cancelled = true;
    };
  }, [publish]);

  const load = useCallback(() => entityStore.readErrors(), []);

  const record = useCallback(
    (entries: LoggedErrorInput[]) => {
      if (entries.length === 0) return;
      const at = Date.now();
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
        const duplicate = [...accepted, ...recent.current].some(
          (existing) =>
            existing.source === candidate.source &&
            existing.entity === candidate.entity &&
            existing.message === candidate.message &&
            candidate.at - existing.at < DEDUPE_WINDOW_MS &&
            candidate.at >= existing.at,
        );
        if (!duplicate) accepted.push(candidate);
      });

      if (accepted.length === 0) return;
      recent.current = [...accepted, ...recent.current].filter(
        (existing) => at - existing.at < DEDUPE_WINDOW_MS && at >= existing.at,
      );
      void entityStore
        .appendErrors(accepted, queueSizeRef.current)
        .then(publish)
        .catch(() => {
          /* a failed write leaves the stored log unchanged */
        });
    },
    [publish],
  );

  const recordLines = useCallback(
    (lines: string[] | undefined) => {
      if (!lines || lines.length === 0) return;
      record(lines.map(loggedFromDetailLine));
    },
    [record],
  );

  const clear = useCallback(() => {
    recent.current = [];
    void entityStore
      .clearErrors()
      .then(() => publish(0))
      .catch(() => {
        /* a failed clear leaves the stored log unchanged */
      });
  }, [publish]);

  const setDialogSuppressed = useCallback((value: boolean) => {
    writeDialogSuppressed(value);
    setDialogSuppressedState(value);
  }, []);

  const setQueueSize = useCallback(
    (value: number) => {
      const next = clampMessageQueueSize(value);
      queueSizeRef.current = next;
      writeQueueSize(next);
      setQueueSizeState(next);
      void entityStore
        .trimErrors(next)
        .then(publish)
        .catch(() => {
          /* a failed trim leaves the stored log unchanged */
        });
    },
    [publish],
  );

  return (
    <ErrorLogContext.Provider
      value={{
        count,
        revision,
        load,
        record,
        recordLines,
        clear,
        dialogSuppressed,
        setDialogSuppressed,
        queueSize,
        setQueueSize,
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
