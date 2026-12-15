import React, { createContext, useContext, useMemo, useState } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { Button } from "../atoms/Button";

export interface DiscoveryRun {
  done: number;
  total: number;
  stop: () => void;
}

const DiscoveryProgressContext = createContext<{
  run: DiscoveryRun | null;
  setRun: (run: DiscoveryRun | null) => void;
} | null>(null);

const idleProgress = {
  run: null as DiscoveryRun | null,
  setRun: () => {},
};

export const DiscoveryProgressProvider = ({
  children,
}: {
  children: React.ReactNode;
}) => {
  const [run, setRun] = useState<DiscoveryRun | null>(null);
  const value = useMemo(() => ({ run, setRun }), [run]);
  return (
    <DiscoveryProgressContext.Provider value={value}>
      {children}
    </DiscoveryProgressContext.Provider>
  );
};

export const useDiscoveryProgress = () =>
  useContext(DiscoveryProgressContext) ?? idleProgress;

export const DiscoveryBar = () => {
  const intl = useIntl();
  const { run } = useDiscoveryProgress();
  if (!run || run.total <= 0) return null;
  const width = Math.min(100, Math.round((run.done / run.total) * 100));
  const label = intl.formatMessage(
    { id: "discovery_progress" },
    { done: run.done, total: run.total },
  );

  return (
    <div className="discovery-bar">
      <Button
        action={run.stop}
        text={<FormattedMessage id="stop_discovery" />}
        btnClassName="btn-danger btn-sm py-0 px-2"
        ariaLabel={intl.formatMessage({ id: "stop_discovery" })}
        test_id="stop-discovery-button"
      />
      <div
        className="progress"
        role="progressbar"
        aria-valuenow={run.done}
        aria-valuemin={0}
        aria-valuemax={run.total}
        aria-valuetext={label}
      >
        <div className="progress-bar" style={{ width: `${width}%` }} />
      </div>
      <span className="discovery-bar-count">{label}</span>
    </div>
  );
};
