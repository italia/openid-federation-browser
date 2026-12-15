import React, { useSyncExternalStore } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import config from "../../package.json";
import {
  formatByteSize,
  getPageMeter,
  subscribePageMeter,
} from "../lib/pageMeter";

export const Footer = () => {
  const intl = useIntl();
  const githubUrl = import.meta.env.VITE_GITHUB_URL || "./";
  const meter = useSyncExternalStore(
    subscribePageMeter,
    getPageMeter,
    getPageMeter,
  );
  const memory = formatByteSize(meter.bytes, (value, digits) =>
    intl.formatNumber(value, {
      maximumFractionDigits: digits,
      minimumFractionDigits: 0,
    }),
  );
  const status = intl.formatMessage(
    { id: "footer_meter_label" },
    { count: meter.entities, memory },
  );

  return (
    <footer id="page-footer" role="contentinfo" tabIndex={-1}>
      <div className="container h-100 d-flex align-items-center justify-content-between footer-bar">
        <nav
          id="footer-legal-nav"
          className="d-flex flex-wrap align-items-center"
          aria-label={intl.formatMessage({ id: "footer_nav_label" })}
        >
          <a
            id="footer-github"
            href={githubUrl}
            className="text-white me-4"
            target="_blank"
            rel="noopener noreferrer"
          >
            <FormattedMessage id="fork_on_github" />
          </a>
          {config.version && (
            <span className="text-white">
              <FormattedMessage id="version" />
              {config.version}
            </span>
          )}
        </nav>
        <p className="footer-meter" title={status} aria-label={status}>
          <span aria-hidden="true">
            {intl.formatMessage(
              { id: "footer_meter" },
              { count: meter.entities, memory },
            )}
          </span>
        </p>
      </div>
    </footer>
  );
};
