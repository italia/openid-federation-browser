import React, { useEffect, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { IconAtom } from "../atoms/Icon";
import {
  ErrorSource,
  LoggedError,
  MAX_LOGGED_ERRORS,
  messageInTimeRange,
  MIN_MESSAGE_QUEUE_SIZE,
} from "../lib/errors";
import { useErrorLog } from "../lib/errorLog";
import { useMemoryUnlock } from "../lib/memoryUnlock";
import styles from "../css/ErrorConsole.module.css";

const sourceLabelId = (source: ErrorSource) => {
  if (source === "fetch") return "error_console_source_fetch";
  if (source === "import") return "error_console_source_import";
  if (source === "update") return "error_console_source_update";
  return "error_console_source_discovery";
};

const sourceBadge = (source: ErrorSource) =>
  source === "update" ? "badge bg-info" : "badge bg-danger";

const matchesQuery = (error: LoggedError, query: string) => {
  const haystack = [error.entity, error.message, error.detail, error.source]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  return haystack.includes(query);
};

const headline = (error: LoggedError) =>
  error.entity ? `${error.entity} — ${error.message}` : error.message;

const PAGE_SIZE = 100;

export const ErrorConsole = () => {
  const intl = useIntl();
  const {
    count,
    revision,
    load,
    clear,
    dialogSuppressed,
    setDialogSuppressed,
    queueSize,
    setQueueSize,
  } = useErrorLog();
  const { unlocked: memoryUnlocked, setUnlocked: setMemoryUnlocked } =
    useMemoryUnlock();
  const [errors, setErrors] = useState<LoggedError[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [queueDraft, setQueueDraft] = useState(String(queueSize));
  const [page, setPage] = useState(0);

  useEffect(() => {
    setQueueDraft(String(queueSize));
  }, [queueSize]);

  const commitQueueSize = (raw: string) => {
    if (!/^\d+$/.test(raw)) {
      setQueueDraft(String(queueSize));
      return;
    }
    const next = Number(raw);
    if (next !== queueSize) setQueueSize(next);
  };

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void load()
        .then((list) => {
          if (cancelled) return;
          setErrors(list);
          setLoaded(true);
        })
        .catch(() => {
          if (!cancelled) setLoaded(true);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [load, revision]);
  const normalizedQuery = query.trim().toLowerCase();
  const visible = errors.filter((error) => {
    if (normalizedQuery && !matchesQuery(error, normalizedQuery)) return false;
    return messageInTimeRange(error.at, from, to);
  });
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = visible.slice(
    safePage * PAGE_SIZE,
    safePage * PAGE_SIZE + PAGE_SIZE,
  );

  const counts: Record<ErrorSource | "total", number> = {
    total: count,
    discovery: errors.filter((error) => error.source === "discovery").length,
    fetch: errors.filter((error) => error.source === "fetch").length,
    import: errors.filter((error) => error.source === "import").length,
    update: errors.filter((error) => error.source === "update").length,
  };

  const cards: { id: string; labelId: string; value: number }[] = [
    { id: "total", labelId: "error_console_total", value: counts.total },
    {
      id: "discovery",
      labelId: "error_console_source_discovery",
      value: counts.discovery,
    },
    {
      id: "fetch",
      labelId: "error_console_source_fetch",
      value: counts.fetch,
    },
    {
      id: "import",
      labelId: "error_console_source_import",
      value: counts.import,
    },
    {
      id: "update",
      labelId: "error_console_source_update",
      value: counts.update,
    },
  ];

  return (
    <section
      className={styles.page}
      aria-labelledby="error-console-title"
      data-testid="error-console"
    >
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <h2 id="error-console-title" className="h5 mb-0">
          <FormattedMessage id="error_console_heading" />
        </h2>
        <div className="d-flex flex-wrap align-items-center gap-3">
          <div className="form-check mb-0">
            <input
              id="error-console-suppress"
              className="form-check-input"
              type="checkbox"
              checked={dialogSuppressed}
              onChange={(event) => setDialogSuppressed(event.target.checked)}
              data-testid="error-console-suppress"
            />
            <label
              className="form-check-label"
              htmlFor="error-console-suppress"
            >
              <FormattedMessage id="error_console_suppress" />
            </label>
          </div>
          <div className="form-check mb-0">
            <input
              id="error-console-memory-unlock"
              className="form-check-input"
              type="checkbox"
              checked={memoryUnlocked}
              onChange={(event) => setMemoryUnlocked(event.target.checked)}
              data-testid="error-console-memory-unlock"
            />
            <label
              className="form-check-label"
              htmlFor="error-console-memory-unlock"
            >
              <FormattedMessage id="error_console_memory_unlock" />
            </label>
          </div>
          <button
            type="button"
            className="btn btn-outline-danger btn-sm"
            onClick={clear}
            disabled={count === 0}
            data-testid="error-console-clear"
          >
            <FormattedMessage id="error_console_clear" />
          </button>
        </div>
      </div>

      <div className={styles.summaryRow}>
        {cards.map((card) => (
          <div className={styles.summaryItem} key={card.id}>
            <div className={styles.summaryCard}>
              <p className={`${styles.meta} ${styles.summaryLabel}`}>
                <FormattedMessage id={card.labelId} />
              </p>
              <p className={styles.summaryValue}>{card.value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className={styles.queueRow}>
        <label className={styles.fieldLabel} htmlFor="error-console-queue-size">
          <FormattedMessage id="error_console_queue_size" />
        </label>
        <input
          id="error-console-queue-size"
          className={`form-control form-control-sm ${styles.queueSize}`}
          type="number"
          inputMode="numeric"
          min={MIN_MESSAGE_QUEUE_SIZE}
          max={MAX_LOGGED_ERRORS}
          step={1}
          value={queueDraft}
          onChange={(event) => {
            const raw = event.target.value;
            setQueueDraft(raw);
            if (!/^\d+$/.test(raw)) return;
            const next = Number(raw);
            if (Math.abs(next - queueSize) === 1) setQueueSize(next);
          }}
          onBlur={(event) => commitQueueSize(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter")
              commitQueueSize(event.currentTarget.value);
          }}
          data-testid="error-console-queue-size"
        />
        <button
          type="button"
          className="btn btn-icon btn-xs py-0 px-1"
          title={intl.formatMessage({ id: "error_console_queue_help" })}
          aria-label={intl.formatMessage({ id: "error_console_queue_help" })}
          data-testid="error-console-queue-help"
        >
          <IconAtom iconID="#it-help-circle" className="icon-xs" />
        </button>
      </div>

      <div className="row g-2 mb-3 align-items-end">
        <div className="col-12 col-lg-6">
          <label className="visually-hidden" htmlFor="error-console-filter">
            <FormattedMessage id="error_console_filter" />
          </label>
          <input
            id="error-console-filter"
            className="form-control"
            type="search"
            value={query}
            placeholder={intl.formatMessage({ id: "error_console_filter" })}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
            }}
            data-testid="error-console-filter"
          />
        </div>
        <div className="col-6 col-lg-3">
          <label className={styles.fieldLabel} htmlFor="error-console-from">
            <FormattedMessage id="error_console_from" />
          </label>
          <input
            id="error-console-from"
            className="form-control"
            type="datetime-local"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setPage(0);
            }}
            data-testid="error-console-from"
          />
        </div>
        <div className="col-6 col-lg-3">
          <label className={styles.fieldLabel} htmlFor="error-console-to">
            <FormattedMessage id="error_console_to" />
          </label>
          <input
            id="error-console-to"
            className="form-control"
            type="datetime-local"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setPage(0);
            }}
            data-testid="error-console-to"
          />
        </div>
      </div>

      {!loaded ? null : visible.length === 0 ? (
        <div className="alert alert-success mb-0" role="status">
          <FormattedMessage
            id={
              errors.length === 0
                ? "error_console_empty"
                : "error_console_no_match"
            }
          />
        </div>
      ) : (
        <>
          <ul className={styles.list}>
            {pageItems.map((error) => {
              const hasDetail =
                error.detail.trim() !== "" && error.detail !== error.message;
              return (
                <li key={error.id}>
                  <details
                    className={styles.entry}
                    data-testid="error-console-entry"
                  >
                    <summary className={styles.summary} title={headline(error)}>
                      <span className={sourceBadge(error.source)}>
                        <FormattedMessage id={sourceLabelId(error.source)} />
                      </span>
                      <span
                        className={styles.summaryText}
                        data-testid="error-console-message"
                      >
                        {headline(error)}
                      </span>
                      <time
                        className={styles.meta}
                        dateTime={new Date(error.at).toISOString()}
                      >
                        {new Date(error.at).toLocaleString(intl.locale)}
                      </time>
                    </summary>
                    <div className={styles.body}>
                      {error.entity && (
                        <p className={styles.entityLine}>
                          <span className="fw-semibold">
                            <FormattedMessage id="error_console_entity" />
                            {": "}
                          </span>
                          <span className={styles.entity}>{error.entity}</span>
                        </p>
                      )}
                      <p className="mb-0 text-break">{error.message}</p>
                      {hasDetail && (
                        <>
                          <p className={styles.detailLabel}>
                            <FormattedMessage id="error_details" />
                          </p>
                          <pre className={styles.detail}>{error.detail}</pre>
                        </>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
          {pageCount > 1 && (
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-3">
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={() => setPage(safePage - 1)}
                disabled={safePage === 0}
                data-testid="error-console-previous"
              >
                <FormattedMessage id="error_console_previous" />
              </button>
              <p
                className={`${styles.meta} mb-0`}
                data-testid="error-console-page"
              >
                <FormattedMessage
                  id="error_console_page"
                  values={{ page: safePage + 1, pages: pageCount }}
                />
              </p>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={() => setPage(safePage + 1)}
                disabled={safePage >= pageCount - 1}
                data-testid="error-console-next"
              >
                <FormattedMessage id="error_console_next" />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};
