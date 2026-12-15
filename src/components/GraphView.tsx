import React from "react";
import { GraphCanvas, GraphCanvasRef } from "reagraph";
import { GraphEdge } from "../lib/graph-data/types";
import { ContextSideBar } from "./ContextSidebar";
import { WarningModalAtom } from "../atoms/WarningModal";
import { InputModalAtom } from "../atoms/InputModal";
import { GraphControlMenuAtom } from "../atoms/GraphControlMenu";
import { FormattedMessage } from "react-intl";
import styles from "../css/BodyComponent.module.css";
import headerStyle from "../css/Header.module.css";
import { GraphSessionProvider, useGraphSession } from "./GraphSession";

const GraphViewBody = () => {
  const session = useGraphSession();

  return (
    <>
      <ContextSideBar />
      <WarningModalAtom
        modalID="error-modal"
        headerID="error_modal_title"
        details={session.errorDetails}
        description={session.errorModalText.message}
        dismissActionID="modal_cancel"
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
          />
          <GraphCanvas
            ref={session.canvasRef as React.Ref<GraphCanvasRef>}
            nodes={session.nodes}
            edges={session.edges}
            selections={session.selections}
            actives={session.actives}
            onNodeClick={(node) => session.toggleNodeSelection(node.id)}
            onCanvasClick={session.clearSelection}
            lassoType="node"
            onLassoEnd={(next) => session.setSelections(next)}
            draggable
            onNodeContextMenu={(node) => session.openNodeMenu(node.id)}
            onEdgeContextMenu={(edge) =>
              session.openEdgeMenu((edge as GraphEdge).id)
            }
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
          background: "rgba(0, 0, 0, .5)",
          color: "white",
        }}
      >
        <span className={headerStyle.headerText} style={{ margin: 5 }}>
          <FormattedMessage id="drag_info" />
        </span>
      </div>
    </>
  );
};

export const GraphView = () => (
  <GraphSessionProvider>
    <GraphViewBody />
  </GraphSessionProvider>
);
