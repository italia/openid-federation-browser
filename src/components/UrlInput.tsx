import React from "react";
import { useEffect, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { handleCollapseVisibility, cleanInput } from "../lib/utils";
import { isValidUrl } from "../lib/utils";
import style from "../css/ContextMenu.module.css";
import bodyStyle from "../css/BodyComponent.module.css";
import { useNavigate } from "react-router-dom";
import { useSearchParams } from "react-router-dom";

export const UrlInput = ({ embedded = false }: { embedded?: boolean }) => {
  const intl = useIntl();
  const [inputValue, setInputValue] = useState("");
  const [doCheck, setDoCheck] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const changeValue = (e: React.ChangeEvent<HTMLInputElement>) =>
    setInputValue(e.target.value);

  const searchType =
    window.location.pathname === "/insertEntityUrl" ? "entity" : "anchor";

  useEffect(() => {
    if (!doCheck) return;
    if (isValidUrl(inputValue)) {
      sessionStorage.setItem(
        "trustAnchorUrl",
        JSON.stringify({
          url: inputValue,
          searchType,
        }),
      );
      sessionStorage.removeItem("currentSession");
      sessionStorage.removeItem("currentSessionName");
      window.dispatchEvent(new Event("trustAnchorUrl"));
      navigate("/graphView", { replace: true });

      handleCollapseVisibility("invalid-input-collapse", false);
      cleanInput("input-value");
    } else {
      handleCollapseVisibility("invalid-input-collapse", true);
    }
    setDoCheck(false);

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doCheck]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Enter") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.id !== "input-value" &&
        target.closest("input, textarea, select")
      ) {
        return;
      }
      setDoCheck(true);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    const urlParam = searchParams.get("node");
    setInputValue(urlParam ? urlParam : "");
    if (urlParam) setDoCheck(true);
  }, [searchParams]);

  const field = (
    <div className={embedded ? undefined : "container"}>
      <div className={style.inlineSubmit}>
        <input
          type="text"
          className={`form-control ${style.contextAccordinText}`}
          id="input-value"
          data-testid="input-value"
          onChange={changeValue}
          placeholder={intl.formatMessage({
            id:
              searchType === "entity"
                ? "insert_entity_url_label"
                : "insert_anchor_url_label",
          })}
        />
        <button
          type="button"
          className={`btn btn-primary ${style.inlineSubmitButton}`}
          onClick={() => setDoCheck(true)}
          data-testid="submit-button"
        >
          <FormattedMessage id="trust_anchor_url_button" />
        </button>
      </div>
      <div className="collapse" id="invalid-input-collapse">
        <div
          className="alert alert-danger alert-dismissible fade show mt-2 mb-0"
          role="alert"
          style={{ fontSize: "14px" }}
        >
          <FormattedMessage id="invalid_url_error_message" />
        </div>
      </div>
    </div>
  );

  if (embedded) return field;

  return <div className={bodyStyle.bodyElement}>{field}</div>;
};
