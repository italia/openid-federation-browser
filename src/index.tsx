import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "bootstrap-italia/dist/css/bootstrap-italia.min.css";
import "bootstrap-italia/dist/plugins/track-focus.js";
import "./css/italia-chrome.css";

const root = ReactDOM.createRoot(
  document.getElementById("root") as HTMLElement,
);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
