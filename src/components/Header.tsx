import React from "react";
import { useIntl } from "react-intl";
import { NavBarAtom } from "../atoms/NavBar";
import { SlimHeader } from "../atoms/SlimHeader";

export const Header = () => {
  const intl = useIntl();

  return (
    <>
      <nav
        className="it-skip-links"
        aria-label={intl.formatMessage({ id: "skip_links" })}
      >
        <a className="visually-hidden-focusable" href="#main-content">
          {intl.formatMessage({ id: "skip_to_content" })}
        </a>
        <a className="visually-hidden-focusable" href="#page-footer">
          {intl.formatMessage({ id: "skip_to_footer" })}
        </a>
      </nav>
      <header className="it-header-wrapper" role="banner">
        <SlimHeader />
        <NavBarAtom />
      </header>
    </>
  );
};
