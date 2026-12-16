import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { FormattedMessage } from "react-intl";
import style from "../css/ContextMenu.module.css";
import modalStyle from "../css/WarningModal.module.css";

export interface WarningModalProps {
  modalID: string;
  headerID: string;
  descriptionID?: string;
  description?: string;
  dismissActionID: string;
  acceptActionID?: string;
  details?: string[];
  onAccept?: () => void;
  onDismiss?: () => void;
  suppressLabelID?: string;
  suppressTestId?: string;
  suppressed?: boolean;
  onSuppressChange?: (checked: boolean) => void;
  onHide?: () => void;
}

export const WarningModalAtom = ({
  modalID,
  headerID,
  descriptionID,
  description,
  dismissActionID,
  acceptActionID,
  details,
  onAccept,
  onDismiss,
  suppressLabelID,
  suppressTestId = "error-modal-suppress",
  suppressed = false,
  onSuppressChange,
  onHide,
}: WarningModalProps) => {
  useEffect(() => {
    if (!onHide) return;
    const node = document.getElementById(modalID);
    if (!node) return;
    const handleHide = () => onHide();
    node.addEventListener("hidden.bs.modal", handleHide);
    return () => node.removeEventListener("hidden.bs.modal", handleHide);
  }, [modalID, onHide]);

  return createPortal(
    <div
      className="modal"
      tabIndex={-1}
      role="dialog"
      id={modalID}
      data-testid="warning-modal"
    >
      <div className="modal-dialog" role="document">
        <div className="modal-content">
          <div className="modal-header">
            <p
              className="modal-title"
              style={{ fontSize: "18px" }}
              id="modal1Title"
            >
              <FormattedMessage id={headerID} />
            </p>
          </div>
          <div
            className={`modal-body${suppressLabelID ? ` ${modalStyle.scrollBody}` : ""}`}
          >
            <p>
              {description !== undefined ? (
                <span className={style.contextAccordinTitle}>
                  {description}
                </span>
              ) : (
                <FormattedMessage id={descriptionID} />
              )}
            </p>
            {details && (
              <ul>
                {details.slice(0, 5).map((detail, index) => {
                  const [entity, message] = detail.split(" - ");
                  return (
                    <li key={index} className={style.contextAccordinText}>
                      <p className="p-warning">{entity}</p>
                      <p className="p-warning">{message}</p>
                    </li>
                  );
                })}
                {details.length > 5 && (
                  <li>
                    <p className="p-warning">
                      <FormattedMessage id="others_ellipsis" />
                    </p>
                  </li>
                )}
              </ul>
            )}
          </div>
          <div
            className={`modal-footer${suppressLabelID ? ` ${modalStyle.footerWithOption}` : ""}`}
          >
            {suppressLabelID && (
              <label
                className={modalStyle.suppressOption}
                htmlFor={`${modalID}-suppress`}
              >
                <input
                  className={modalStyle.suppressInput}
                  type="checkbox"
                  id={`${modalID}-suppress`}
                  checked={suppressed}
                  onChange={(event) => onSuppressChange?.(event.target.checked)}
                  data-testid={suppressTestId}
                />
                <span>
                  <FormattedMessage id={suppressLabelID} />
                </span>
              </label>
            )}
            <div
              className={suppressLabelID ? modalStyle.footerActions : undefined}
            >
              <button
                data-testid="warning-modal-dismiss-button"
                className="btn btn-outline-primary btn-sm"
                type="button"
                data-bs-dismiss="modal"
                onClick={onDismiss}
              >
                <FormattedMessage id={dismissActionID} />
              </button>
              {acceptActionID && (
                <button
                  data-testid="warning-modal-accept-button"
                  className="btn btn-primary btn-sm"
                  type="button"
                  data-bs-dismiss="modal"
                  onClick={onAccept}
                >
                  <FormattedMessage id={acceptActionID} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
