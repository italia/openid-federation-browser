import React from "react";
import { IconAtom } from "./Icon";
import { useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import axios, { AxiosError } from "axios";
import style from "../css/ContextMenu.module.css";
import { loggedFromThrown, ModalErrorHandler } from "../lib/errors";

export interface SubAdvanceFilterProps {
  id: string;
  subordinateUrl: string;
  originalList: string[];
  onListChange: (list: string[]) => void;
  showModalError: ModalErrorHandler;
}

export const SubAdvanceFiltersAtom = ({
  id,
  subordinateUrl,
  originalList,
  onListChange,
  showModalError,
}: SubAdvanceFilterProps) => {
  const intl = useIntl();
  const [trustMarked, setTrustMarked] = useState(false);
  const [intermediate, setIntermediate] = useState(false);
  const [entityType, setEntityType] = useState("");
  const [trustMarkID, setTrustMarkID] = useState("");

  const fetchItems = async () => {
    const params = new URLSearchParams();

    if (trustMarked) {
      params.append("trust_marked", "true");
    }

    if (intermediate) {
      params.append("intermediate", "true");
    }

    if (entityType !== "") {
      params.append("entity_type", entityType);
    }

    if (trustMarkID !== "") {
      params.append("trust_mark_id", trustMarkID);
    }

    try {
      const response = await axios.get(subordinateUrl, {
        params,
      });

      onListChange(response.data);
    } catch (error) {
      const response = (error as AxiosError).response;
      const logged = loggedFromThrown("fetch", error, subordinateUrl);

      if (response?.status === 400) {
        const errorData = response?.data as { error_description?: string };
        const message = errorData.error_description || logged.message;
        showModalError([message], [{ ...logged, message }]);
        return;
      }

      const message = response?.statusText || logged.message || "Unknown error";
      showModalError([message], [{ ...logged, message }]);
    }
  };

  const restoreItems = () => onListChange(originalList);

  return (
    <div style={{ padding: "12px" }}>
      <div className="container">
        <div className="row">
          <div className="col-6">
            <div className={`${style.contextAccordinText}`}>
              <input
                className="form-check-input"
                type="checkbox"
                onChange={(e) => setTrustMarked(e.target.checked)}
                id={`${id}-trustMarked`}
              />
              <label
                className="form-check-label"
                htmlFor={`${id}-trustMarked`}
                style={{ padding: "0 0.75rem" }}
              >
                Trust Marked
              </label>
            </div>
          </div>
          <div className="col-6">
            <div className={`${style.contextAccordinText}`}>
              <input
                className="form-check-input"
                type="checkbox"
                onChange={(e) => setIntermediate(e.target.checked)}
                id={`${id}-intermediate`}
              />
              <label
                className="form-check-label"
                htmlFor={`${id}-intermediate`}
                style={{ padding: "0 0.75rem" }}
              >
                Intermediate
              </label>
            </div>
          </div>
        </div>

        <div className="row mt-1">
          <div className="col-11">
            <input
              type="text"
              className={`form-control ${style.contextAccordinText}`}
              id={`${id}-trustMarkID`}
              onChange={(e) => setTrustMarkID(e.target.value)}
              placeholder={intl.formatMessage({
                id: "trust_mark_id_placeholder",
              })}
            />
          </div>
        </div>

        <div className="row mt-1">
          <div className="col-11">
            <input
              type="text"
              className={`form-control ${style.contextAccordinText}`}
              id={`${id}-entityType`}
              onChange={(e) => setEntityType(e.target.value)}
              placeholder={intl.formatMessage({
                id: "entity_type_placeholder",
              })}
            />
          </div>
        </div>

        <div className="row mt-2">
          <div className="col-3">
            <button
              className="btn btn-primary btn-icon btn-xs py-1 px-1"
              title={intl.formatMessage({ id: "search" })}
              aria-label={intl.formatMessage({ id: "search" })}
              onClick={() => fetchItems()}
            >
              <IconAtom
                iconID="#it-search"
                className="icon-xs icon-white"
                isRounded={false}
              />
              <span className={style.contextAccordinButton}>
                <FormattedMessage id="search" />
              </span>
            </button>
          </div>
          <div className="col-3">
            <button
              className="btn btn-warning btn-icon btn-xs py-1 px-1"
              title={intl.formatMessage({ id: "restore" })}
              aria-label={intl.formatMessage({ id: "restore" })}
              onClick={() => restoreItems()}
            >
              <IconAtom
                iconID="#it-restore"
                className="icon-xs icon-white"
                isRounded={false}
              />
              <span className={style.contextAccordinButton}>
                <FormattedMessage id="restore" />
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
