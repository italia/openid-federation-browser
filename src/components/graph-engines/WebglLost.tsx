import React from "react";
import { FormattedMessage } from "react-intl";

export const WebglLost = ({ onReload }: { onReload: () => void }) => (
  <div
    data-testid="webgl-lost"
    style={{
      position: "absolute",
      inset: 0,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 12,
      padding: 16,
      textAlign: "center",
      color: "white",
      background: "rgba(0, 0, 0, 0.55)",
    }}
  >
    <p style={{ margin: 0, maxWidth: 420 }}>
      <FormattedMessage id="webgl_lost" />
    </p>
    <button type="button" className="btn btn-primary btn-sm" onClick={onReload}>
      <FormattedMessage id="reload_view" />
    </button>
  </div>
);
