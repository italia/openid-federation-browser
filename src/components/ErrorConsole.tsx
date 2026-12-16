import React, { useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { ErrorSource, LoggedError } from "../lib/errors";
import { useErrorLog } from "../lib/errorLog";
import { useMemoryUnlock } from "../lib/memoryUnlock";
import styles from "../css/ErrorConsole.module.css";

const sourceLabelId = (source: ErrorSource) => {
  if (source === "fetch") return "error_console_source_fetch";
  if (source === "import") return "error_console_source_import";
  return "error_console_source_discovery";
};

const matchesQuery = (error: LoggedError, query: string) => {
  const haystack = [error.entity, error.message, error.detail, error.source]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();
  return haystack.includes(query);
};

const headline = (error: LoggedError) =>
  error.entity ? `${error.entity} — ${error.message}` : error.message;

export const ErrorConsole = () => {
  const intl = useIntl();
  const { errors, clear, dialogSuppressed, setDialogSuppressed } =
    useErrorLog();
  const { unlocked: memoryUnlocked, setUnlocked: setMemoryUnlocked } =
    useMemoryUnlock();
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const visible = normalizedQuery
    ? errors.filter((error) => matchesQuery(error, normalizedQuery))
    : errors;

  const counts: Record<ErrorSource | "total", number> = {
    total: errors.length,
    discovery: errors.filter((error) => error.source === "discovery").length,
    fetch: errors.filter((error) => error.source === "fetch").length,
    import: errors.filter((error) => error.source === "import").length,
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
            disabled={errors.length === 0}
            data-testid="error-console-clear"
          >
            <FormattedMessage id="error_console_clear" />
          </button>
        </div>
      </div>

      <div className="row g-2 mb-3">
        {cards.map((card) => (
          <div className="col-6 col-lg-3" key={card.id}>
            <div className={styles.summaryCard}>
              <p className={`${styles.meta} ${styles.summaryLabel}`}>
                <FormattedMessage id={card.labelId} />
              </p>
              <p className={styles.summaryValue}>{card.value}</p>
            </div>
          </div>
        ))}
      </div>

      {errors.length > 0 && (
        <div className="mb-3">
          <label className="visually-hidden" htmlFor="error-console-filter">
            <FormattedMessage id="error_console_filter" />
          </label>
          <input
            id="error-console-filter"
            className="form-control"
            type="search"
            value={query}
            placeholder={intl.formatMessage({ id: "error_console_filter" })}
            onChange={(event) => setQuery(event.target.value)}
            data-testid="error-console-filter"
          />
        </div>
      )}

      {visible.length === 0 ? (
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
        <ul className={styles.list}>
          {visible.map((error) => {
            const hasDetail =
              error.detail.trim() !== "" && error.detail !== error.message;
            return (
              <li key={error.id}>
                <details
                  className={styles.entry}
                  data-testid="error-console-entry"
                >
                  <summary className={styles.summary} title={headline(error)}>
                    <span className="badge bg-danger">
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
      )}
    </section>
  );
};
