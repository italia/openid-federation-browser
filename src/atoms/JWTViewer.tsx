import React, { useEffect, useState } from "react";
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
}

export const JWTViewer = ({
  id,
  raw,
  decodedPayload,
  decodedHeader,
  validationFn,
  headerValidationFn,
  schemaUrl,
  headerSchemaUrl,
}: ECViewerProps) => {
  const intl = useIntl();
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

  const decodedPayloadStr = JSON.stringify(decodedPayload, null, 4);
  const decodedHeaderStr = JSON.stringify(decodedHeader, null, 4);
  const [activeTab, setActiveTab] = useState<"header" | "payload">("header");

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    setActiveTab((current) => (current === "header" ? "payload" : "header"));
  };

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
        const [validHead, headerrors] = await headerValidationFn(decodedHeader);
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

  return (
    <div className="container" style={{ width: "100%", padding: "14px 24px" }}>
      <div className="row" style={{ padding: "8px" }}>
        {validationFn && (
          <div className="col">
            <table
              style={{ width: "100%", tableLayout: "fixed" }}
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
                <span className={style.contextAccordinText}>
                  {validationError}
                </span>
              </div>
            )}
            <table
              className="mt-3"
              style={{ width: "100%", tableLayout: "fixed" }}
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
        )}
      </div>
      <div className="row" style={{ padding: "8px" }}>
        <div className="col-4">
          <button
            className="btn btn-primary btn-icon btn-xs py-1 px-1"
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
    </div>
  );
};
