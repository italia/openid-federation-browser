import React, { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PaginatedListAtom } from "../atoms/PaginatedList";
import { getSessionsList, restoreSession } from "../lib/utils";
import { publishCurrentSession } from "../lib/discoveryRequest";
import { deleteSession } from "../lib/utils";
import { FormattedMessage, useIntl } from "react-intl";
import { ViewImportAtom } from "../atoms/ViewImport";
import { timestampToLocaleString } from "../lib/utils";
import { Session } from "../lib/types";
import { Button } from "../atoms/Button";
import bodyStyle from "../css/BodyComponent.module.css";
import style from "../css/ContextMenu.module.css";

export const RestoreView = () => {
  const intl = useIntl();
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<Session[]>(getSessionsList());

  // A new component type on each render remounts every row. The CORS banner
  // appears after the first paint and was detaching the Restore button.
  const ItemsRenderer = useCallback(
    ({ items }: { items: Session[] }) => {
      return (
        <table
          style={{ listStyleType: "none", width: "100%" }}
          data-testid="session-table"
        >
          <thead>
            <tr className={`primary-bg ${style.contextHeaderText}`}>
              <th>
                <div className={`row justify-content-center`}>
                  <FormattedMessage id="screenshot" />
                </div>
              </th>
              <th>
                <div className={`row justify-content-center`}>
                  <FormattedMessage id="session_name" />
                </div>
              </th>
              <th>
                <div className={`row justify-content-center`}>
                  <FormattedMessage id="date" />
                </div>
              </th>
              <th>
                <div className={`row justify-content-center`}>
                  <FormattedMessage id="actions" />
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {items &&
              items.map((d) => (
                <tr key={d.sessionName} data-testid="session-row">
                  <th style={{ width: "162px" }}>
                    <div className="row justify-content-center">
                      <img
                        data-testid="screenshot"
                        src={d.screenShot}
                        style={{ width: "160px", height: "60px" }}
                        alt="screenshot"
                      />
                    </div>
                  </th>
                  <th style={{ width: "280px" }}>
                    <div
                      className={`row justify-content-center ${style.contextAccordinText}`}
                      data-testid="session-name"
                    >
                      {d.label}
                    </div>
                  </th>
                  <th style={{ width: "160px" }}>
                    <div
                      className={`row justify-content-center ${style.contextAccordinText}`}
                      data-testid="session-date"
                    >
                      {timestampToLocaleString(d.date)}
                    </div>
                  </th>
                  <th style={{ width: "90px" }}>
                    <div className="row justify-content-center">
                      <Button
                        action={() => {
                          void restoreSession(d.sessionName).then(() => {
                            publishCurrentSession();
                            navigate("/graphView", { replace: true });
                          });
                        }}
                        text={intl.formatMessage({ id: "restore" })}
                        title={intl.formatMessage({ id: "load" })}
                        btnClassName="btn-icon btn-sm py-0 px-1 btn-success"
                        ariaLabel={intl.formatMessage({ id: "load" })}
                        iconID="#it-plus"
                        textClassName={style.contextAccordinButton}
                        style={{ width: "90px" }}
                        test_id="restore-session-button"
                      />
                    </div>
                    <div className="row justify-content-center mt-1">
                      <Button
                        action={() => {
                          deleteSession(d.sessionName);
                          setSessions(getSessionsList());
                        }}
                        text={intl.formatMessage({ id: "delete" })}
                        title={intl.formatMessage({ id: "delete" })}
                        ariaLabel={intl.formatMessage({ id: "delete" })}
                        iconID="#it-minus"
                        btnClassName="btn-icon btn-sm py-0 px-1 btn-danger"
                        textClassName={style.contextAccordinButton}
                        style={{ width: "90px" }}
                        test_id="delete-session-button"
                      />
                    </div>
                  </th>
                </tr>
              ))}
          </tbody>
        </table>
      );
    },
    [intl, navigate],
  );

  return (
    <div className={bodyStyle.bodyElement}>
      <section aria-labelledby="import-file-title">
        <h2 id="import-file-title" className="h5 mb-3">
          <FormattedMessage id="from_file" />
        </h2>
        <ViewImportAtom />
      </section>
      <section className="mt-5" aria-labelledby="saved-sessions-title">
        <h2 id="saved-sessions-title" className="h5 mb-3">
          <FormattedMessage id="from_previous_session" />
        </h2>
        {sessions.length === 0 ? (
          <h6>
            <FormattedMessage id="no_session_available" />
          </h6>
        ) : (
          <PaginatedListAtom
            itemsPerPage={5}
            items={sessions}
            ItemsRenderer={ItemsRenderer}
            filterFn={undefined}
          />
        )}
      </section>
    </div>
  );
};
