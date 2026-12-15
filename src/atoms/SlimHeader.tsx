import React from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { Link } from "react-router-dom";
import style from "../css/Header.module.css";
import { IconAtom } from "./Icon";
import { LangMenu } from "./LangMenu";

export const SlimHeader = () => {
  const intl = useIntl();
  const githubUrl = import.meta.env.VITE_GITHUB_URL || "./";

  return (
    <div className="it-header-slim-wrapper bg-primary">
      <div className="container">
        <div className="it-header-slim-wrapper-content d-flex justify-content-between align-items-center">
          <h1 className="header-app-title mb-0">
            <Link to="/">
              <FormattedMessage id="title" />
            </Link>
          </h1>
          <div className="it-header-slim-right-zone">
            <a
              className="btn btn-primary btn-icon btn-full header-github"
              title={intl.formatMessage({ id: "fork_on_github" })}
              aria-label={intl.formatMessage({ id: "fork_on_github" })}
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <IconAtom
                iconID="#it-github"
                className="icon-primary"
                isRounded={true}
              />
              <span className={`d-none d-lg-block ${style.headerText}`}>
                <FormattedMessage id="fork_on_github" />
              </span>
            </a>
            <LangMenu />
          </div>
        </div>
      </div>
    </div>
  );
};
