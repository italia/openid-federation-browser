import React from "react";
import { FormattedMessage, useIntl } from "react-intl";
import config from "../../package.json";

export const Footer = () => {
  const intl = useIntl();
  const githubUrl = import.meta.env.VITE_GITHUB_URL || "./";

  return (
    <footer id="page-footer" role="contentinfo" tabIndex={-1}>
      <div className="container h-100 d-flex align-items-center">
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
      </div>
    </footer>
  );
};
