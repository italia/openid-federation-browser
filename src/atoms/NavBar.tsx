import React, { useEffect, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { Link, useLocation } from "react-router-dom";
import { useErrorLog } from "../lib/errorLog";

const NAV_ITEMS = [
  {
    to: "/insertUrl",
    messageId: "insert_trust_node_url_option",
    testId: "insert-trust-url-link",
  },
  {
    to: "/insertEntityUrl",
    messageId: "insert_entity_node_url_option",
    testId: "insert-entity-url-link",
  },
  {
    to: "/restoreSession",
    messageId: "restore_session_label",
    testId: "restore-session-link",
  },
] as const;

export const NavBarAtom = () => {
  const intl = useIntl();
  const location = useLocation();
  const { errors } = useErrorLog();
  const [hasGraphInitialized, setHasGraphInitialized] = useState(
    () =>
      sessionStorage.getItem("currentSession") !== null ||
      sessionStorage.getItem("trustAnchorUrl") !== null,
  );

  useEffect(() => {
    if (location.pathname === "/graphView") {
      setHasGraphInitialized(true);
    }
  }, [location.pathname]);

  const isActive = (path: string) =>
    location.pathname === path ||
    (path === "/insertUrl" &&
      (location.pathname === "/" || location.pathname === "/listUrl"));

  const showCurrentView =
    hasGraphInitialized || location.pathname === "/graphView";
  const showErrorConsole =
    showCurrentView ||
    location.pathname === "/errorConsole" ||
    errors.length > 0;

  return (
    <div className="it-header-navbar-wrapper app-header-navbar">
      <div className="container">
        <div className="row">
          <div className="col-12">
            <nav
              className="navbar navbar-expand-lg has-megamenu"
              aria-label={intl.formatMessage({ id: "main_navigation" })}
            >
              <div className="menu-wrapper">
                <ul className="navbar-nav titillium-web-bold">
                  {NAV_ITEMS.map((item) => (
                    <li className="nav-item" key={item.to}>
                      <Link
                        className={`nav-link${isActive(item.to) ? " active" : ""}`}
                        to={item.to}
                        aria-current={isActive(item.to) ? "page" : undefined}
                        data-testid={item.testId}
                      >
                        <span>
                          <FormattedMessage id={item.messageId} />
                        </span>
                      </Link>
                    </li>
                  ))}
                  {showCurrentView && (
                    <li className="nav-item">
                      <Link
                        className={`nav-link${location.pathname === "/graphView" ? " active" : ""}`}
                        to="/graphView"
                        aria-current={
                          location.pathname === "/graphView"
                            ? "page"
                            : undefined
                        }
                        data-testid="current-view-link"
                      >
                        <span>
                          <FormattedMessage id="current_view_label" />
                        </span>
                      </Link>
                    </li>
                  )}
                  {showErrorConsole && (
                    <li className="nav-item">
                      <Link
                        className={`nav-link${location.pathname === "/errorConsole" ? " active" : ""}`}
                        to="/errorConsole"
                        aria-current={
                          location.pathname === "/errorConsole"
                            ? "page"
                            : undefined
                        }
                        aria-label={
                          errors.length > 0
                            ? intl.formatMessage(
                                { id: "error_console_link_label" },
                                { count: errors.length },
                              )
                            : undefined
                        }
                        data-testid="error-console-link"
                      >
                        <span>
                          <FormattedMessage id="error_console_label" />
                          {errors.length > 0 && (
                            <span
                              className="badge rounded-pill bg-danger ms-2"
                              data-testid="error-console-count"
                            >
                              {errors.length}
                            </span>
                          )}
                        </span>
                      </Link>
                    </li>
                  )}
                </ul>
              </div>
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
};
