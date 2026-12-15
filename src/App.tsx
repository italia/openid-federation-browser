import "./App.css";
import React from "react";
import { Header } from "./components/Header";
import { Footer } from "./atoms/Footer";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { FormattedMessage } from "react-intl";
import { useEffect, useState } from "react";
import trustChainList from "./assets/trustAnchorsList.json";
import axios from "axios";
import { UrlInput } from "./components/UrlInput";
import { TrustAnchorPage } from "./components/TrustAnchorPage";
import { RestoreView } from "./components/RestoreView";
import { GraphView } from "./components/GraphView";
import { ErrorConsole } from "./components/ErrorConsole";
import { LocaleProvider } from "./lib/locale";
import { ErrorLogProvider } from "./lib/errorLog";
import bodyStyle from "./css/BodyComponent.module.css";

const App = () => {
  const [corsEnabled, setCorsEnabled] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    if (trustChainList.length) {
      const testUrl =
        (import.meta.env.VITE_CORS_PROXY || "") +
        trustChainList[0].url +
        "/.well-known/openid-federation";

      axios.get(testUrl, { signal: controller.signal }).catch((e) => {
        if (axios.isCancel(e) || e.code === "ERR_CANCELED") return;
        if (e.request?.status === 0) setCorsEnabled(true);
      });
    }

    return () => controller.abort();
  }, []);

  return (
    <div className="App app-shell">
      <LocaleProvider>
        <BrowserRouter basename={import.meta.env.VITE_BASE_PATH}>
          <ErrorLogProvider>
            <Header />
            <main id="main-content" className="app-main">
              {corsEnabled && (
                <div className="container mt-3">
                  <div className="alert alert-warning" role="alert">
                    <FormattedMessage id="cors_warning" />
                    <a
                      href={`${import.meta.env.VITE_CORS_DOCS_URL}` || "/"}
                      className="alert-link ms-2"
                    >
                      <FormattedMessage id="read_more" />
                    </a>
                  </div>
                </div>
              )}

              <div className={bodyStyle.bodyContainer}>
                <Routes>
                  <Route path="/" Component={TrustAnchorPage} />
                  <Route path="/insertUrl" Component={TrustAnchorPage} />
                  <Route path="/listUrl" Component={TrustAnchorPage} />
                  <Route path="/restoreSession" Component={RestoreView} />
                  <Route path="/insertEntityUrl" Component={UrlInput} />
                  <Route path="/graphView" Component={GraphView} />
                  <Route path="/errorConsole" Component={ErrorConsole} />
                </Routes>
              </div>
            </main>
            <Footer />
          </ErrorLogProvider>
        </BrowserRouter>
        <canvas id="canvas" style={{ display: "none" }}></canvas>
      </LocaleProvider>
    </div>
  );
};

export default App;
