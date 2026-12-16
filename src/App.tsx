import "./App.css";
import React from "react";
import { Header } from "./components/Header";
import { Footer } from "./atoms/Footer";
import {
  DiscoveryBar,
  DiscoveryProgressProvider,
} from "./lib/discoveryProgress";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { FormattedMessage } from "react-intl";
import { useEffect, useRef, useState } from "react";
import trustChainList from "./assets/trustAnchorsList.json";
import axios from "axios";
import { UrlInput } from "./components/UrlInput";
import { TrustAnchorPage } from "./components/TrustAnchorPage";
import { RestoreView } from "./components/RestoreView";
import { GraphView } from "./components/GraphView";
import { ErrorConsole } from "./components/ErrorConsole";
import { LocaleProvider } from "./lib/locale";
import { ErrorLogProvider } from "./lib/errorLog";
import { MemoryUnlockProvider } from "./lib/memoryUnlock";
import { hideModal, isModalShowed } from "./lib/utils";
import {
  CURRENT_SESSION_KEY,
  TRUST_ANCHOR_URL_KEY,
} from "./lib/discoveryRequest";
import bodyStyle from "./css/BodyComponent.module.css";

const GRAPH_MODALS = [
  "error-modal",
  "export-modal",
  "save-title-modal",
  "warning-modal",
  "add-entity-modal",
  "clear-viewport-modal",
  "memory-pressure-modal",
];

const AppRoutes = () => {
  const location = useLocation();
  const showGraph = location.pathname === "/graphView";
  const shouldMountGraph =
    showGraph ||
    sessionStorage.getItem(CURRENT_SESSION_KEY) !== null ||
    sessionStorage.getItem(TRUST_ANCHOR_URL_KEY) !== null;
  const [graphMounted, setGraphMounted] = useState(shouldMountGraph);
  const graphSlot = useRef<HTMLDivElement>(null);
  if (shouldMountGraph && !graphMounted) setGraphMounted(true);

  useEffect(() => {
    const node = graphSlot.current;
    if (!node) return;
    if (showGraph) node.removeAttribute("inert");
    else node.setAttribute("inert", "");
  }, [showGraph, graphMounted]);

  useEffect(() => {
    if (showGraph) return;
    GRAPH_MODALS.forEach((id) => {
      if (isModalShowed(id)) hideModal(id);
    });
  }, [showGraph]);

  return (
    <div className={bodyStyle.stage}>
      {graphMounted && (
        <div
          ref={graphSlot}
          className={bodyStyle.graphSlot}
          aria-hidden={!showGraph}
        >
          <GraphView />
        </div>
      )}
      {!showGraph && (
        <div
          className={graphMounted ? bodyStyle.pageCover : bodyStyle.pageFlow}
        >
          <Routes>
            <Route path="/" Component={TrustAnchorPage} />
            <Route path="/insertUrl" Component={TrustAnchorPage} />
            <Route path="/listUrl" Component={TrustAnchorPage} />
            <Route path="/restoreSession" Component={RestoreView} />
            <Route path="/insertEntityUrl" Component={UrlInput} />
            <Route path="/errorConsole" Component={ErrorConsole} />
          </Routes>
        </div>
      )}
    </div>
  );
};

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
            <MemoryUnlockProvider>
              <DiscoveryProgressProvider>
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
                    <AppRoutes />
                  </div>
                </main>
                <DiscoveryBar />
                <Footer />
              </DiscoveryProgressProvider>
            </MemoryUnlockProvider>
          </ErrorLogProvider>
        </BrowserRouter>
        <canvas id="canvas" style={{ display: "none" }}></canvas>
      </LocaleProvider>
    </div>
  );
};

export default App;
