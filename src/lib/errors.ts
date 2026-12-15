import axios from "axios";

export type ErrorSource = "discovery" | "fetch" | "import";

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
