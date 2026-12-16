import React, { useState } from "react";
import { Link } from "react-router-dom";
import { IconAtom } from "./Icon";
import { FormattedMessage, useIntl } from "react-intl";
import headerStyle from "../css/Header.module.css";
import bodyStyle from "../css/BodyComponent.module.css";
import {
  LayoutKind,
  VIEW_ENGINES,
  ViewEngineId,
} from "../lib/graph-view/types";

export interface GraphControlMenuAtomProps {
  showTCButton: boolean;
  canClear: boolean;
  canUpdate: boolean;
  onUpdateFederation: () => void;
  onSessionSave: () => void;
  onExport: () => void;
  onTCCopy: () => void;
  onEntityAdd: () => void;
  onClearViewport: () => void;
  canRemoveSelected: boolean;
  onRemoveSelected: () => void;
  onRemoveSelectedSubordinates: () => void;
  logosVisible: boolean;
  onToggleLogos: () => void;
  onGapChange: (gap: number) => void;
  onArrange: () => void;
  onShrink: () => void;
  onLayout: (kind: LayoutKind) => void;
  onResetArrangement: () => void;
  onCenter: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  engine: ViewEngineId;
  onEngineChange: (engine: ViewEngineId) => void;
}

export const GraphControlMenuAtom = ({
  showTCButton,
  canClear,
  canUpdate,
  onUpdateFederation,
  onSessionSave,
  onExport,
  onTCCopy,
  onEntityAdd,
  onClearViewport,
  canRemoveSelected,
  onRemoveSelected,
  onRemoveSelectedSubordinates,
  logosVisible,
  onToggleLogos,
  onGapChange,
  onArrange,
  onShrink,
  onLayout,
  onResetArrangement,
  onCenter,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  engine,
  onEngineChange,
}: GraphControlMenuAtomProps) => {
  const intl = useIntl();
  const [collapsed, setCollapsed] = useState(false);
  const [gapText, setGapText] = useState(() => {
    const stored = Number(localStorage.getItem("node-gap"));
    return String(Number.isFinite(stored) && stored > 0 ? stored : 24);
  });
  const [layoutKind, setLayoutKind] = useState<LayoutKind>("star");
  const collapseLabel = intl.formatMessage({
    id: collapsed ? "expand_viewport_commands" : "collapse_viewport_commands",
  });
  return (
    <div
      className={`${bodyStyle.viewportControls}${collapsed ? ` ${bodyStyle.viewportControlsCollapsed}` : ""}`}
      role="region"
      aria-labelledby="viewport-commands-title"
    >
      <div className={bodyStyle.viewportControlsHeader}>
        <h2
          id="viewport-commands-title"
          className={bodyStyle.viewportControlsTitle}
        >
          <FormattedMessage id="viewport_commands" />
        </h2>
        <button
          type="button"
          className="btn btn-icon btn-sm"
          aria-expanded={!collapsed}
          aria-controls="viewport-commands-body"
          aria-label={collapseLabel}
          title={collapseLabel}
          data-testid="collapse-viewport-commands"
          onClick={() => setCollapsed((open) => !open)}
        >
          <IconAtom
            iconID={collapsed ? "#it-expand" : "#it-collapse"}
            className="icon-sm"
            isRounded={false}
          />
        </button>
      </div>
      <div
        id="viewport-commands-body"
        className={bodyStyle.viewportControlsBody}
        hidden={collapsed}
      >
        <div className={`${bodyStyle.gapActions} mt-2`}>
          <button
            type="button"
            className={`btn btn-primary btn-sm py-1 px-2 ${headerStyle.headerText}`}
            onClick={onUndo}
            disabled={!canUndo}
            data-testid="undo-view-button"
            title={intl.formatMessage({ id: "undo_shortcut" })}
          >
            <FormattedMessage id="undo" />
          </button>
          <button
            type="button"
            className={`btn btn-primary btn-sm py-1 px-2 ${headerStyle.headerText}`}
            onClick={onRedo}
            disabled={!canRedo}
            data-testid="redo-view-button"
            title={intl.formatMessage({ id: "redo_shortcut" })}
          >
            <FormattedMessage id="redo" />
          </button>
        </div>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onClearViewport}
          disabled={!canClear}
          data-testid="clear-viewport-button"
        >
          <div className="row align-items-start">
            <div className="col-3">
              <IconAtom
                iconID="#it-delete"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-md-auto">
              <span className="titillium-web-bold" style={{ fontSize: "14px" }}>
                <FormattedMessage id="clear_viewport" />
              </span>
            </div>
          </div>
        </button>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onRemoveSelected}
          disabled={!canRemoveSelected}
          data-testid="remove-selected-button"
        >
          <div className="row flex-nowrap align-items-center">
            <div className="col-auto">
              <IconAtom
                iconID="#it-minus"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-auto">
              <span
                className="titillium-web-bold"
                style={{ fontSize: "14px", whiteSpace: "nowrap" }}
              >
                <FormattedMessage id="remove_selected_nodes" />
              </span>
            </div>
          </div>
        </button>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onRemoveSelectedSubordinates}
          disabled={!canRemoveSelected}
          data-testid="remove-selected-subordinates-button"
        >
          <div className="row flex-nowrap align-items-center">
            <div className="col-auto">
              <IconAtom
                iconID="#it-minus"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-auto">
              <span
                className="titillium-web-bold"
                style={{ fontSize: "14px", whiteSpace: "nowrap" }}
              >
                <FormattedMessage id="remove_selected_nodes_subordinates" />
              </span>
            </div>
          </div>
        </button>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onEntityAdd}
          data-testid="add-entity-button"
        >
          <div className="row align-items-start">
            <div className="col-3">
              <IconAtom
                iconID="#it-plus"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-md-auto">
              <span className="titillium-web-bold" style={{ fontSize: "14px" }}>
                <FormattedMessage id="add_entity" />
              </span>
            </div>
          </div>
        </button>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onUpdateFederation}
          disabled={!canUpdate}
          data-testid="update-federation-button"
        >
          <div className="row align-items-start">
            <div className="col-3">
              <IconAtom
                iconID="#it-restore"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-md-auto">
              <span className="titillium-web-bold" style={{ fontSize: "14px" }}>
                <FormattedMessage id="update_federation" />
              </span>
            </div>
          </div>
        </button>
        <Link className="nav-link" to="/restoreSession">
          <button
            className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
            style={{ display: "block", width: "100%" }}
            data-testid="upload-button"
          >
            <div className="row">
              <div className="col-3">
                <IconAtom
                  iconID="#it-upload"
                  className="icon-sm icon-white"
                  isRounded={false}
                />
              </div>
              <div className="col-md-auto">
                <span
                  className="titillium-web-bold"
                  style={{ fontSize: "14px" }}
                >
                  <FormattedMessage id="upload_view" />
                </span>
              </div>
            </div>
          </button>
        </Link>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onExport}
          data-testid="export-button"
        >
          <div className="row align-items-start">
            <div className="col-3">
              <IconAtom
                iconID="#it-download"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-md-auto">
              <span className="titillium-web-bold" style={{ fontSize: "14px" }}>
                <FormattedMessage id="export" />
              </span>
            </div>
          </div>
        </button>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onSessionSave}
          data-testid="save-button"
        >
          <div className="row">
            <div className="col-3">
              <IconAtom
                iconID="#it-bookmark"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-md-auto">
              <span className="titillium-web-bold" style={{ fontSize: "14px" }}>
                <FormattedMessage id="save_view" />
              </span>
            </div>
          </div>
        </button>
        {showTCButton && (
          <button
            className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
            style={{ display: "block", width: "100%" }}
            onClick={onTCCopy}
            data-testid="export-tc-button"
          >
            <div className="row">
              <div className="col-3">
                <IconAtom
                  iconID="#it-plug"
                  className="icon-sm icon-white"
                  isRounded={false}
                />
              </div>
              <div className="col-md-auto">
                <span
                  className="titillium-web-bold"
                  style={{ fontSize: "14px" }}
                >
                  <FormattedMessage id="export_tc" />
                </span>
              </div>
            </div>
          </button>
        )}
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onToggleLogos}
          aria-pressed={logosVisible}
          data-testid="show-logos-button"
        >
          <div className="row">
            <div className="col-3">
              <IconAtom
                iconID="#it-password-invisible"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-md-auto">
              <span className="titillium-web-bold" style={{ fontSize: "14px" }}>
                <FormattedMessage id="show_logos" />
              </span>
            </div>
          </div>
        </button>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onCenter}
          data-testid="center-view-button"
        >
          <div className="row">
            <div className="col-3">
              <IconAtom
                iconID="#it-fullscreen"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-md-auto">
              <span className="titillium-web-bold" style={{ fontSize: "14px" }}>
                <FormattedMessage id="center_view" />
              </span>
            </div>
          </div>
        </button>
        <button
          className={`btn btn-primary btn-sm py-1 px-2 mt-2 ${headerStyle.headerText}`}
          style={{ display: "block", width: "100%" }}
          onClick={onResetArrangement}
          disabled={!canClear}
          data-testid="reset-arrangement-button"
        >
          <div className="row align-items-start">
            <div className="col-3">
              <IconAtom
                iconID="#it-refresh"
                className="icon-sm icon-white"
                isRounded={false}
              />
            </div>
            <div className="col-md-auto">
              <span className="titillium-web-bold" style={{ fontSize: "14px" }}>
                <FormattedMessage id="reset_arrangement" />
              </span>
            </div>
          </div>
        </button>
        <div className={bodyStyle.gapField}>
          <label htmlFor="node-gap">
            <span className="visually-hidden">
              <FormattedMessage id="node_gap" />
            </span>
            <input
              id="node-gap"
              data-testid="node-gap"
              type="number"
              min={1}
              value={gapText}
              onChange={(event) => {
                const text = event.target.value;
                setGapText(text);
                const next = Number(text);
                if (!Number.isFinite(next) || next <= 0) return;
                onGapChange(next);
              }}
            />
          </label>
          <div className={bodyStyle.gapActions}>
            <button
              type="button"
              className={`btn btn-primary btn-sm py-1 px-2 ${headerStyle.headerText}`}
              onClick={onArrange}
              data-testid="space-nodes-button"
            >
              <FormattedMessage id="space_nodes" />
            </button>
            <button
              type="button"
              className={`btn btn-primary btn-sm py-1 px-2 ${headerStyle.headerText}`}
              onClick={onShrink}
              data-testid="shrink-nodes-button"
            >
              <FormattedMessage id="shrink_nodes" />
            </button>
          </div>
        </div>
        <div className={bodyStyle.layoutField}>
          <label className="visually-hidden" htmlFor="layout-kind">
            <FormattedMessage id="layout_kind" />
          </label>
          <select
            id="layout-kind"
            className={bodyStyle.layoutSelect}
            data-testid="layout-kind-select"
            aria-label={intl.formatMessage({ id: "layout_kind" })}
            value={layoutKind}
            onChange={(event) =>
              setLayoutKind(event.target.value as LayoutKind)
            }
          >
            <option value="star">
              {intl.formatMessage({ id: "layout_star" })}
            </option>
            <option value="tree-down">
              {intl.formatMessage({ id: "layout_tree_down" })}
            </option>
            <option value="tree-up">
              {intl.formatMessage({ id: "layout_tree_up" })}
            </option>
          </select>
          <button
            type="button"
            className={`btn btn-primary btn-sm py-1 px-2 ${headerStyle.headerText}`}
            onClick={() => onLayout(layoutKind)}
            data-testid="layout-apply-button"
          >
            <FormattedMessage id="layout_apply" />
          </button>
        </div>
        <select
          className={bodyStyle.engineSelect}
          data-testid="view-engine-select"
          aria-label={intl.formatMessage({ id: "view_engine" })}
          value={engine}
          onChange={(event) =>
            onEngineChange(event.target.value as ViewEngineId)
          }
        >
          {VIEW_ENGINES.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
};
