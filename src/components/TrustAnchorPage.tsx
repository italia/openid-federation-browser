import React from "react";
import { FormattedMessage } from "react-intl";
import { AnchorList } from "./AnchorList";
import { UrlInput } from "./UrlInput";
import bodyStyle from "../css/BodyComponent.module.css";

export const TrustAnchorPage = () => {
  return (
    <div className={bodyStyle.bodyElement}>
      <section aria-labelledby="arbitrary-url-title">
        <h2 id="arbitrary-url-title" className="h5 mb-3">
          <FormattedMessage id="arbitrary_url_heading" />
        </h2>
        <UrlInput embedded />
      </section>
      <section className="mt-5" aria-labelledby="catalog-title">
        <h2 id="catalog-title" className="h5 mb-3">
          <FormattedMessage id="catalog_trust_anchors_heading" />
        </h2>
        <AnchorList embedded />
      </section>
    </div>
  );
};
