import React, { useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { ErrorSource, LoggedError } from "../lib/errors";
import { useErrorLog } from "../lib/errorLog";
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

export const ErrorConsole = () => {
  const intl = useIntl();
  const { errors, clear } = useErrorLog();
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
      <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-4">
        <h2 id="error-console-title" className="h5 mb-0">
          <FormattedMessage id="error_console_heading" />
        </h2>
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

      <div className="row g-3 mb-4">
        {cards.map((card) => (
          <div className="col-6 col-lg-3" key={card.id}>
            <div className="card h-100">
              <div className="card-body py-3">
                <p className={`${styles.meta} mb-1`}>
                  <FormattedMessage id={card.labelId} />
                </p>
                <p className={styles.summaryValue}>{card.value}</p>
              </div>
            </div>
          </div>
        ))}
      </div>

      {errors.length > 0 && (
        <div className="mb-4">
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
        <ul className="list-unstyled mb-0 d-flex flex-column gap-3">
          {visible.map((error) => {
            const hasDetail =
              error.detail.trim() !== "" && error.detail !== error.message;
            return (
              <li key={error.id} data-testid="error-console-entry">
                <article className={styles.entry}>
                  <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                    <span className="badge bg-danger">
                      <FormattedMessage id={sourceLabelId(error.source)} />
                    </span>
                    <time
                      className={styles.meta}
                      dateTime={new Date(error.at).toISOString()}
                    >
                      {new Date(error.at).toLocaleString(intl.locale)}
                    </time>
                  </div>
                  {error.entity && (
                    <p className="mb-1">
                      <span className="fw-semibold">
                        <FormattedMessage id="error_console_entity" />
                        {": "}
                      </span>
                      <span className={styles.entity}>{error.entity}</span>
                    </p>
                  )}
                  <p
                    className="mb-0 text-break"
                    data-testid="error-console-message"
                  >
                    {error.message}
                  </p>
                  {hasDetail && (
                    <details className="mt-2">
                      <summary className={styles.detailToggle}>
                        <FormattedMessage id="error_details" />
                      </summary>
                      <pre className={styles.detail}>{error.detail}</pre>
                    </details>
                  )}
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
