import React, { useEffect, useSyncExternalStore } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import config from "../../package.json";
import {
  DB_SAMPLE_MS,
  formatByteSize,
  getPageMeter,
  refreshDatabase,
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
  const formatNumber = (value: number, digits: number) =>
    intl.formatNumber(value, {
      maximumFractionDigits: digits,
      minimumFractionDigits: 0,
    });
  const memory = formatByteSize(meter.bytes, formatNumber);
  const database = meter.database;
  const values = {
    count: meter.entities,
    memory,
    dbEntities: database?.entities ?? 0,
    dbStatements: database?.statements ?? 0,
    dbNodes: database?.nodes ?? 0,
    dbEdges: database?.edges ?? 0,
    dbSnapshots: database ? database.snapshotNodes + database.snapshotEdges : 0,
    dbSessions: database?.sessions ?? 0,
    dbErrors: database?.errors ?? 0,
    dbMemory: formatByteSize(database?.bytes ?? 0, formatNumber),
    dbQuota: formatByteSize(database?.quota ?? 0, formatNumber),
    quota: database && database.quota > 0 ? "known" : "none",
  };
  const withDatabase = database !== null;
  const status = intl.formatMessage(
    { id: withDatabase ? "footer_meter_label_db" : "footer_meter_label" },
    values,
  );
  const visible = intl.formatMessage(
    { id: withDatabase ? "footer_meter_db" : "footer_meter" },
    values,
  );

  useEffect(() => {
    void refreshDatabase();
    const timer = window.setInterval(() => {
      void refreshDatabase();
    }, DB_SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, []);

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
          <span aria-hidden="true">{visible}</span>
        </p>
      </div>
    </footer>
  );
};
