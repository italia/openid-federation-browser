import React from "react";
import { useIntl, FormattedMessage } from "react-intl";
import { GraphEdge, GraphNode } from "../lib/graph-data/types";
import { isNode } from "../lib/graph-data/utils";
import { NodeMenuAtom } from "../atoms/NodeMenu";
import { EdgeMenuAtom } from "../atoms/EdgeMenu";
import { IconAtom } from "../atoms/Icon";
import { Button } from "../atoms/Button";
import { useGraphSession } from "./GraphSession";

export const ContextSideBar = () => {
  const intl = useIntl();
  const {
    sidebarVisible,
    closeSidebar,
    currentContextMenu,
    onNodesAdd,
    onNodesRemove,
    onEdgeAdd,
    onEdgeRemove,
    onModalError,
    isDisconnected,
    isDiscovered,
    isInDiscoveryQueue,
    isFailed,
    onSelection,
  } = useGraphSession();

  const dataPresent = currentContextMenu !== undefined;

  return (
    <div
      data-testid="context-sidebar"
      className={`sidebar-wrapper ${sidebarVisible ? "show" : "collapse"}`}
      style={{
        border: "solid hsl(210,4%,78%)",
        backgroundColor: "hsl(0, 0%, 96%)",
        height: "88%",
        zIndex: 10,
        position: "absolute",
        minWidth: "34rem",
        top: "110px",
        left: "0px",
        width: "34rem",
        overflowY: "scroll",
        overflowX: "hidden",
      }}
    >
      <div className="container">
        <div className="row justify-content-center">
          <div className="col-md-10">
            <h3>
              <FormattedMessage id="inspection_window" />
            </h3>
          </div>
          <div className="col-md-auto">
            <button
              type="button"
              className="btn btn-link p-0"
              aria-label={intl.formatMessage({ id: "modal_cancel" })}
              onClick={closeSidebar}
            >
              <IconAtom iconID="#it-close" className="icon-sm" />
            </button>
          </div>
        </div>
      </div>
      {dataPresent ? (
        isNode(currentContextMenu) ? (
          <NodeMenuAtom
            data={currentContextMenu as GraphNode}
            onNodesRemove={onNodesRemove}
            onNodesAdd={onNodesAdd}
            onEdgeAdd={(node: string) => onEdgeAdd(currentContextMenu.id, node)}
            isFailed={isFailed}
            isInDiscoveryQueue={isInDiscoveryQueue}
            isDiscovered={isDiscovered}
            onSelection={onSelection}
            onModalError={onModalError}
            isDisconnected={(node: string) =>
              isDisconnected(currentContextMenu.id, node)
            }
          />
        ) : (
          <EdgeMenuAtom data={currentContextMenu as GraphEdge} />
        )
      ) : (
        <div className="alert alert-warning" role="alert">
          <IconAtom iconID="#it-warning" className="icon-sm" />
          <span>
            <FormattedMessage id="no_data_selected" />
          </span>
        </div>
      )}

      <div className="row justify-content-center">
        <div className="col-md-6" style={{ position: "relative", top: "10px" }}>
          <Button
            text={<FormattedMessage id="delete_element" />}
            iconID="#it-delete"
            btnClassName="btn btn-danger btn-sm"
            action={() => {
              if (!dataPresent || !currentContextMenu) return;
              if (isNode(currentContextMenu))
                onNodesRemove([currentContextMenu.id]);
              else onEdgeRemove(currentContextMenu.id);
              closeSidebar();
            }}
          />
        </div>
        <div className="col-md-6" style={{ position: "relative", top: "10px" }}>
          {dataPresent && currentContextMenu && !isNode(currentContextMenu) && (
            <Button
              text={<FormattedMessage id="select_linked_entity" />}
              iconID="#it-pin"
              btnClassName="btn btn-primary btn-sm"
              action={() =>
                onSelection((currentContextMenu as GraphEdge).target)
              }
            />
          )}
        </div>
      </div>
    </div>
  );
};
