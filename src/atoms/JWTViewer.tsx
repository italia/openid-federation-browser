import React, { useEffect, useRef, useState } from "react";
import style from "../css/ContextMenu.module.css";
import { IconAtom } from "./Icon";
import { FormattedMessage, useIntl } from "react-intl";
import { CodeViewer } from "./CodeViewer";

type SchemaValidity = "UNKNOWN" | "VALID" | "INVALID";

export interface ECViewerProps {
  id: string;
  raw: string;
  decodedPayload: object;
  decodedHeader: object;
  validationFn?: (payload: object) => Promise<[boolean, string | undefined]>;
  headerValidationFn?: (
    header: object,
  ) => Promise<[boolean, string | undefined]>;
  schemaUrl?: string;
  headerSchemaUrl?: string;
  /** Tabs keep one pane visible. Sections stack Header above Payload. */
  layout?: "tabs" | "sections";
  showValidation?: boolean;
}

export const SchemaStatus = ({
  id,
  decodedPayload,
  decodedHeader,
  validationFn,
  headerValidationFn,
  schemaUrl,
  headerSchemaUrl,
}: Omit<ECViewerProps, "raw" | "layout" | "showValidation">) => {
  const [schemaValidity, setSchemaValidity] =
    useState<SchemaValidity>("UNKNOWN");
  const [validationError, setValidationError] = useState<string | undefined>(
    undefined,
  );
  const [headerSchemaValidity, setHeaderSchemaValidity] =
    useState<SchemaValidity>("UNKNOWN");
  const [headerValidationError, setHeaderValidationError] = useState<
    string | undefined
  >(undefined);

  useEffect(() => {
    const validateSchema = async () => {
      if (!validationFn && !headerValidationFn) return;

      if (validationFn) {
        const [valid, errors] = await validationFn(decodedPayload);
        if (valid) {
          setSchemaValidity("VALID");
        } else {
          setSchemaValidity("INVALID");
          setValidationError(errors);
        }
      }

      if (headerValidationFn) {
        const [validHead, headerrors] =
          await headerValidationFn(decodedHeader);
        if (validHead) {
          setHeaderSchemaValidity("VALID");
        } else {
          setHeaderSchemaValidity("INVALID");
          setHeaderValidationError(headerrors);
        }
      }
    };

    if (schemaValidity === "UNKNOWN" || headerSchemaValidity === "UNKNOWN") {
      validateSchema();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schemaValidity, headerSchemaValidity]);

  if (!validationFn) return null;

  return (
    <div className="row" style={{ padding: "8px" }}>
      <div className="col">
        <table
          className="table table-sm align-middle mb-2 inspection-status"
          data-testid={`${id}-schema-validation-table-payload`}
        >
          <tbody>
            <tr>
              <td>
                <IconAtom
                  iconID={`${schemaValidity === "VALID" ? "#it-check" : "#it-close"}`}
                  className={`icon-sm ${schemaValidity === "VALID" ? "icon-success" : "icon-danger"}`}
                  isRounded={false}
                />
                <span className={style.contextAccordinText}>
                  {schemaValidity === "UNKNOWN" ? (
                    <FormattedMessage id="validate_schema" />
                  ) : schemaValidity === "VALID" ? (
                    <FormattedMessage id="valid_schema" />
                  ) : (
                    <FormattedMessage id="invalid_schema" />
                  )}
                </span>
              </td>
              {schemaUrl && (
                <td>
                  <a href={schemaUrl} className={style.contextAccordinText}>
                    <FormattedMessage id="schema_validation_url" />
                  </a>
                </td>
              )}
            </tr>
          </tbody>
        </table>
        {validationError && (
          <div className="alert alert-danger" role="alert">
            <span className={style.contextAccordinText}>{validationError}</span>
          </div>
        )}
        <table
          className="table table-sm align-middle mt-3 mb-2 inspection-status"
          data-testid={`${id}-schema-validation-table-header`}
        >
          <tbody>
            <tr>
              <td>
                <IconAtom
                  iconID={`${headerSchemaValidity === "VALID" ? "#it-check" : "#it-close"}`}
                  className={`icon-sm ${headerSchemaValidity === "VALID" ? "icon-success" : "icon-danger"}`}
                  isRounded={false}
                />
                <span className={style.contextAccordinText}>
                  {headerSchemaValidity === "UNKNOWN" ? (
                    <FormattedMessage id="validate_header_schema" />
                  ) : headerSchemaValidity === "VALID" ? (
                    <FormattedMessage id="valid_header_schema" />
                  ) : (
                    <FormattedMessage id="invalid_header_schema" />
                  )}
                </span>
              </td>
              {headerSchemaUrl && (
                <td>
                  <a
                    href={headerSchemaUrl}
                    className={style.contextAccordinText}
                  >
                    <FormattedMessage id="schema_validation_url" />
                  </a>
                </td>
              )}
            </tr>
          </tbody>
        </table>
        {headerValidationError && (
          <div className="alert alert-danger" role="alert">
            <span className={style.contextAccordinText}>
              {headerValidationError}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

const JwtSection = ({
  id,
  titleId,
  code,
}: {
  id: string;
  titleId: string;
  code: string;
}) => {
  const intl = useIntl();
  const copyLabel = intl.formatMessage({ id: `copy_${titleId}` });
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const copy = () => {
    navigator.clipboard
      .writeText(code)
      .then(() => {
        setCopied(true);
        window.clearTimeout(copiedTimer.current);
        copiedTimer.current = window.setTimeout(() => setCopied(false), 1000);
      })
      .catch(() => undefined);
  };

  return (
    <section
      className="jwt-section"
      id={id}
      aria-labelledby={`${id}-title`}
      data-testid={`${id}-section`}
    >
      <div className="jwt-section-title">
        <h3 id={`${id}-title`}>
          <FormattedMessage id={titleId} />
        </h3>
        <button
          type="button"
          className={`btn btn-icon btn-xs jwt-section-copy${copied ? " copied" : ""}`}
          title={copyLabel}
          aria-label={copyLabel}
          data-testid={`${id}-copy`}
          onClick={copy}
        >
          <IconAtom iconID="#it-copy" className="icon-xs" isRounded={false} />
        </button>
      </div>
      <CodeViewer language="json" code={code} />
    </section>
  );
};

export const JWTViewer = ({
  id,
  raw,
  decodedPayload,
  decodedHeader,
  validationFn,
  headerValidationFn,
  schemaUrl,
  headerSchemaUrl,
  layout = "tabs",
  showValidation = true,
}: ECViewerProps) => {
  const intl = useIntl();
  const decodedPayloadStr = JSON.stringify(decodedPayload, null, 4);
  const decodedHeaderStr = JSON.stringify(decodedHeader, null, 4);
  const [activeTab, setActiveTab] = useState<"header" | "payload">("header");

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    setActiveTab((current) => (current === "header" ? "payload" : "header"));
  };

  return (
    <div className="container py-2">
      {showValidation && (
        <SchemaStatus
          id={id}
          decodedPayload={decodedPayload}
          decodedHeader={decodedHeader}
          validationFn={validationFn}
          headerValidationFn={headerValidationFn}
          schemaUrl={schemaUrl}
          headerSchemaUrl={headerSchemaUrl}
        />
      )}
      <div className="row" style={{ padding: "8px" }}>
        <div className="col-12">
          <button
            className="btn btn-primary btn-icon btn-xs py-1 px-2 w-100 text-nowrap justify-content-center"
            title={intl.formatMessage({ id: "copy_raw_jwt" })}
            aria-label={intl.formatMessage({ id: "copy_raw_jwt" })}
            onClick={() => navigator.clipboard.writeText(raw)}
            data-testid="copy-raw-jwt-button"
          >
            <IconAtom
              iconID="#it-copy"
              className="icon-xs icon-white"
              isRounded={false}
            />
            <span className={style.contextAccordinButton}>
              <FormattedMessage id="copy_raw_jwt" />
            </span>
          </button>
        </div>
      </div>
      {layout === "sections" ? (
        <div className="row" style={{ padding: "8px" }}>
          <div className="col">
            <JwtSection
              id={`${id}-header`}
              titleId="header"
              code={decodedHeaderStr}
            />
            <JwtSection
              id={`${id}-payload`}
              titleId="payload"
              code={decodedPayloadStr}
            />
          </div>
        </div>
      ) : (
        <div className="row" style={{ padding: "8px" }}>
          <div className="col">
            <ul
              className="nav nav-tabs auto"
              data-testid="jwt-tabs"
              role="tablist"
            >
              <li className="nav-item">
                <button
                  type="button"
                  data-testid="jwt-header-tab"
                  className={`nav-link ${activeTab === "header" ? "active" : ""}`}
                  id={`${id}-nav-header-tab`}
                  role="tab"
                  aria-selected={activeTab === "header"}
                  aria-controls={`${id}-nav-header`}
                  tabIndex={activeTab === "header" ? 0 : -1}
                  onClick={() => setActiveTab("header")}
                  onKeyDown={onTabKeyDown}
                >
                  <span className={style.contextAccordinText}>
                    <FormattedMessage id="header" />
                  </span>
                </button>
              </li>
              <li className="nav-item" data-testid="jwt-payload-li">
                <button
                  type="button"
                  data-testid="jwt-payload-tab"
                  className={`nav-link ${activeTab === "payload" ? "active" : ""}`}
                  id={`${id}-nav-payload-tab`}
                  role="tab"
                  aria-selected={activeTab === "payload"}
                  aria-controls={`${id}-nav-payload`}
                  tabIndex={activeTab === "payload" ? 0 : -1}
                  onClick={() => setActiveTab("payload")}
                  onKeyDown={onTabKeyDown}
                >
                  <span className={style.contextAccordinText}>
                    <FormattedMessage id="payload" />
                  </span>
                </button>
              </li>
            </ul>
            <div className="tab-content" id="nav-tabContent">
              <div
                className={`tab-pane fade ${activeTab === "header" ? "show active" : ""}`}
                id={`${id}-nav-header`}
                role="tabpanel"
                aria-labelledby={`${id}-nav-header-tab`}
                data-testid="jwt-header-tab-content"
                hidden={activeTab !== "header"}
              >
                <CodeViewer language="json" code={decodedHeaderStr} />
              </div>
              <div
                className={`tab-pane fade ${activeTab === "payload" ? "show active" : ""}`}
                id={`${id}-nav-payload`}
                role="tabpanel"
                aria-labelledby={`${id}-nav-payload-tab`}
                data-testid="jwt-payload-tab-content"
                hidden={activeTab !== "payload"}
              >
                <CodeViewer language="json" code={decodedPayloadStr} />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
