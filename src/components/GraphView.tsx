import React, { useMemo, useRef } from "react";
import { ContextSideBar } from "./ContextSidebar";
import { WarningModalAtom } from "../atoms/WarningModal";
import { InputModalAtom } from "../atoms/InputModal";
import { GraphControlMenuAtom } from "../atoms/GraphControlMenu";
import { FormattedMessage } from "react-intl";
import styles from "../css/BodyComponent.module.css";
import headerStyle from "../css/Header.module.css";
import { GraphSessionProvider, useGraphSession } from "./GraphSession";
import { GraphStage } from "./graph-engines/GraphStage";
import { GraphViewportHandle } from "../lib/graph-view/types";
import { useErrorLog } from "../lib/errorLog";
import { useDiscoveryProgress } from "../lib/discoveryProgress";
import { useMemoryUnlock } from "../lib/memoryUnlock";
import { limitVisible, nodeBudget } from "../lib/graph-view/budget";
import {
  clusteringActive,
  isClusterParent,
  projectVisible,
} from "../lib/graph-view/project";

const GraphViewBody = () => {
  const session = useGraphSession();
  const { run: discoveryRun } = useDiscoveryProgress();
  const { dialogSuppressed, setDialogSuppressed } = useErrorLog();
  const { unlocked: memoryUnlocked, setUnlocked: setMemoryUnlocked } =
    useMemoryUnlock();
  const clickTimer = useRef<number | undefined>(undefined);
  const clusters = useMemo(
    () => clusteringActive(session.nodes, session.edges),
    [session.nodes, session.edges],
  );
  const drawn = useMemo(() => {
    const projected = projectVisible(session.nodes, session.edges, {
      expanded: session.expanded,
      revealed: session.revealed,
      logos: true,
      showLabels: true,
    });
    return limitVisible(
      projected.nodes,
      projected.edges,
      nodeBudget(session.engine),
    );
  }, [
    session.nodes,
    session.edges,
    session.expanded,
    session.revealed,
    session.engine,
  ]);

  return (
    <>
      <ContextSideBar />
      <WarningModalAtom
        modalID="memory-pressure-modal"
        headerID="memory_pressure_title"
        descriptionID="memory_pressure_message"
        dismissActionID="memory_pressure_continue"
        acceptActionID="memory_pressure_block"
        onAccept={session.blockMemoryUse}
        onDismiss={session.resumeMemoryUse}
        suppressLabelID="memory_pressure_unlock"
        suppressTestId="memory-pressure-unlock"
        suppressed={memoryUnlocked}
        onSuppressChange={setMemoryUnlocked}
        onHide={() => {
          if (session.consumeMemoryBlock()) return;
          session.resumeMemoryUse();
        }}
      />
      <WarningModalAtom
        modalID="error-modal"
        headerID="error_modal_title"
        details={session.errorDetails}
        description={session.errorModalText.message}
        dismissActionID="modal_cancel"
        suppressLabelID="error_dialog_suppress"
        suppressed={dialogSuppressed}
        onSuppressChange={setDialogSuppressed}
      />
      <WarningModalAtom
        modalID="export-modal"
        headerID="static_dynamic_title"
        descriptionID="static_dynamic_choice_message"
        dismissActionID="dynamic"
        acceptActionID="static"
        onAccept={() => session.exportGraph(true)}
        onDismiss={() => session.exportGraph(false)}
      />
      <InputModalAtom
        modalID="save-title-modal"
        headerID="save_name_title"
        placeorderID="save_name_message"
        dismissActionID="modal_cancel"
        acceptActionID="save"
        inputVerifyFn={(name) => name === ""}
        onAccept={session.saveNamedSession}
      />
      <WarningModalAtom
        modalID="warning-modal"
        headerID="warning_modal_title"
        descriptionID="warning_modal_message"
        dismissActionID="modal_cancel"
        acceptActionID="modal_confirm"
        onAccept={session.acceptDiscoverList}
        onDismiss={session.dismissDiscoverList}
      />
      <WarningModalAtom
        modalID="clear-viewport-modal"
        headerID="clear_viewport_title"
        descriptionID="clear_viewport_message"
        dismissActionID="modal_cancel"
        acceptActionID="clear_viewport_confirm"
        onAccept={session.clearViewport}
      />
      <InputModalAtom
        modalID="add-entity-modal"
        headerID="save_name_title"
        placeorderID="insert_entity_url_label"
        dismissActionID="modal_cancel"
        acceptActionID="add"
        invalidInputMessageID="invalid_url_error_message"
        inputVerifyFn={(name) => !session.isValidUrl(name)}
        onAccept={session.addEntity}
      />
      <div id="content-body" className={styles.graphAtom}>
        <div data-testid="graph-view">
          <GraphControlMenuAtom
            onSessionSave={session.onSessionSave}
            onExport={session.onExport}
            onTCCopy={session.onTCCopy}
            showTCButton={session.tc !== undefined}
            onEntityAdd={session.onEntityAdd}
            onClearViewport={session.onClearViewport}
            canClear={session.nodes.length > 0}
            canRemoveSelected={session.selections.length > 0}
            onRemoveSelected={session.onRemoveSelected}
            onRemoveSelectedSubordinates={session.onRemoveSelectedSubordinates}
            canUpdate={
              session.nodes.length > 0 && !session.updating && !discoveryRun
            }
            onUpdateFederation={session.onUpdateFederation}
            logosVisible={session.logosVisible}
            onToggleLogos={session.toggleLogos}
            onGapChange={session.setGapPx}
            onArrange={session.arrangeNodes}
            onShrink={session.shrinkNodes}
            onLayout={session.layoutNodes}
            onResetArrangement={session.resetArrangement}
            onCenter={session.centerView}
            canUndo={session.canUndo}
            canRedo={session.canRedo}
            onUndo={session.undo}
            onRedo={session.redo}
            engine={session.engine}
            onEngineChange={session.setEngine}
          />
          <GraphStage
            key={session.engine}
            ref={session.viewportRef as React.Ref<GraphViewportHandle>}
            engine={session.engine}
            nodes={drawn.nodes}
            edges={drawn.edges}
            selections={session.selections}
            actives={session.actives}
            logosVisible={session.logosVisible}
            onNodeClick={(id) => {
              window.clearTimeout(clickTimer.current);
              session.holdRevealed(id);
              if (!isClusterParent(session.nodes, session.edges, id)) {
                session.toggleNodeSelection(id);
                return;
              }
              clickTimer.current = window.setTimeout(() => {
                session.toggleNodeSelection(id);
              }, 350);
            }}
            onNodeDoubleClick={(id) => {
              window.clearTimeout(clickTimer.current);
              if (!isClusterParent(session.nodes, session.edges, id))
                return false;
              session.toggleExpanded(id);
              return true;
            }}
            onCanvasClick={session.clearSelection}
            onNodeContextMenu={(id) => {
              session.holdRevealed(id);
              session.openNodeMenu(id);
            }}
            onEdgeContextMenu={(id) => session.openEdgeMenu(id)}
            onLassoEnd={(next) => {
              session.holdRevealed(next);
              session.setSelections(next);
            }}
            onViewCommit={session.onViewCommit}
          />
        </div>
      </div>
      <div
        id="notification"
        style={{
          display: "none",
          zIndex: 9,
          position: "absolute",
          bottom: 20,
          right: 15,
          padding: 1,
          color: "white",
        }}
      >
        <span className="badge bg-success">{session.notification}</span>
      </div>
      <div
        style={{
          zIndex: 9,
          userSelect: "none",
          position: "absolute",
          bottom: 0,
          right: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: 4,
        }}
      >
        {drawn.omitted > 0 && (
          <div style={{ background: "rgba(0, 0, 0, .5)", color: "white" }}>
            <span className={headerStyle.headerText} style={{ margin: 5 }}>
              <FormattedMessage
                id="render_budget"
                values={{ omitted: drawn.omitted }}
              />
            </span>
          </div>
        )}
        {clusters && (
          <div style={{ background: "rgba(0, 0, 0, .5)", color: "white" }}>
            <span className={headerStyle.headerText} style={{ margin: 5 }}>
              <FormattedMessage id="cluster_info" />
            </span>
          </div>
        )}
        <div style={{ background: "rgba(0, 0, 0, .5)", color: "white" }}>
          <span className={headerStyle.headerText} style={{ margin: 5 }}>
            <FormattedMessage id="drag_info" />
          </span>
        </div>
      </div>
    </>
  );
};

export const GraphView = () => (
  <GraphSessionProvider>
    <GraphViewBody />
  </GraphSessionProvider>
);
