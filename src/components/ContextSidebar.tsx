import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useIntl, FormattedMessage } from "react-intl";
import { GraphEdge, GraphNode } from "../lib/graph-data/types";
import { isNode } from "../lib/graph-data/utils";
import { NodeMenuAtom } from "../atoms/NodeMenu";
import { EdgeMenuAtom } from "../atoms/EdgeMenu";
import { IconAtom } from "../atoms/Icon";
import { Button } from "../atoms/Button";
import { useGraphSession } from "./GraphSession";
import styles from "../css/InspectionWindow.module.css";
import {
  INSPECTION_MIN_WIDTH,
  clampInspectionWidth,
  inspectionMaxWidth,
  openInspectionPopup,
  readInspectionWidth,
  storeInspectionWidth,
  syncDocumentStyles,
} from "../lib/inspectionWindow";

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

  const title = intl.formatMessage({ id: "inspection_window" });
  const [detached, setDetached] = useState(false);
  const [popupMount, setPopupMount] = useState<HTMLElement | null>(null);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(() =>
    readInspectionWidth(
      typeof window === "undefined" ? 1200 : window.innerWidth,
    ),
  );
  const [dragging, setDragging] = useState(false);
  const widthRef = useRef(width);
  const popupRef = useRef<Window | null>(null);
  const dragOrigin = useRef({ x: 0, width: 0 });
  const resizing = useRef(false);
  widthRef.current = width;

  const dataPresent = currentContextMenu !== undefined;
  const popped = detached && popupMount !== null;
  const target = popped ? popupMount : slot;

  const applyWidth = useCallback((value: number, persist = true) => {
    const next = clampInspectionWidth(value, window.innerWidth);
    widthRef.current = next;
    setWidth(next);
    if (persist) storeInspectionWidth(next);
  }, []);

  const detach = () => {
    const opened = openInspectionPopup(title);
    if (!opened) return;
    popupRef.current = opened.popup;
    setPopupMount(opened.mount);
    setDetached(true);
  };

  const dock = () => setDetached(false);

  useEffect(() => {
    if (!sidebarVisible && detached) setDetached(false);
  }, [sidebarVisible, detached]);

  useLayoutEffect(() => {
    const host = document.getElementById("content-body");
    if (!host) return;
    if (!sidebarVisible) {
      host.style.removeProperty("--controls-shift");
      return;
    }
    const inspectionDock = document.querySelector<HTMLElement>(
      "[data-inspection-dock]",
    );
    const shift = inspectionDock ? inspectionDock.offsetWidth : 0;
    host.style.setProperty("--controls-shift", `${shift + 12}px`);
  }, [sidebarVisible, width, popped, dragging]);

  useEffect(() => {
    return () => {
      const popup = popupRef.current;
      popupRef.current = null;
      if (popup && !popup.closed) popup.close();
    };
  }, []);

  useEffect(() => {
    if (detached) return;
    const popup = popupRef.current;
    if (!popup) return;
    popupRef.current = null;
    setPopupMount(null);
    if (!popup.closed) popup.close();
  }, [detached]);

  useEffect(() => {
    if (!detached) return;
    const popup = popupRef.current;
    if (!popup) return;

    const observer = new MutationObserver(() => {
      if (!popup.closed) syncDocumentStyles(document, popup.document);
    });
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    const poll = window.setInterval(() => {
      if (!popup.closed) return;
      window.clearInterval(poll);
      popupRef.current = null;
      setPopupMount(null);
      setDetached(false);
    }, 400);

    return () => {
      observer.disconnect();
      window.clearInterval(poll);
    };
  }, [detached]);

  useEffect(() => {
    const popup = popupRef.current;
    if (!popup || popup.closed) return;
    popup.document.title = title;
  }, [title, detached]);

  useEffect(() => {
    const onResize = () =>
      setWidth((current) => clampInspectionWidth(current, window.innerWidth));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const endDrag = (targetEl?: HTMLDivElement, pointerId?: number) => {
    if (!resizing.current) return;
    resizing.current = false;
    setDragging(false);
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
    if (
      targetEl &&
      pointerId !== undefined &&
      targetEl.hasPointerCapture(pointerId)
    ) {
      targetEl.releasePointerCapture(pointerId);
    }
    storeInspectionWidth(widthRef.current);
  };

  const onResizeStart = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    resizing.current = true;
    dragOrigin.current = { x: event.clientX, width: widthRef.current };
    setDragging(true);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* The pointer is already inactive. */
    }
  };

  const onResizeMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!resizing.current) return;
    applyWidth(
      dragOrigin.current.width + event.clientX - dragOrigin.current.x,
      false,
    );
  };

  const onResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 64 : 16;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      applyWidth(widthRef.current + step);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      applyWidth(widthRef.current - step);
    } else if (event.key === "Home") {
      event.preventDefault();
      applyWidth(INSPECTION_MIN_WIDTH);
    } else if (event.key === "End") {
      event.preventDefault();
      applyWidth(inspectionMaxWidth(window.innerWidth));
    }
  };

  const maxWidth = inspectionMaxWidth(
    typeof window === "undefined" ? 1200 : window.innerWidth,
  );

  const panel = (
    <div
      className={styles.panel}
      data-testid="context-sidebar"
      role="complementary"
      aria-labelledby="inspection-window-title"
    >
      <div className={styles.header}>
        <h2 id="inspection-window-title" className={styles.title}>
          <FormattedMessage id="inspection_window" />
        </h2>
        <div className={styles.headerActions}>
          {popped ? (
            <button
              type="button"
              className="btn btn-icon btn-sm"
              aria-label={intl.formatMessage({ id: "dock_inspection" })}
              title={intl.formatMessage({ id: "dock_inspection" })}
              data-testid="dock-inspection"
              onClick={dock}
            >
              <IconAtom iconID="#it-minimize" className="icon-sm" />
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-icon btn-sm"
              aria-label={intl.formatMessage({ id: "detach_inspection" })}
              title={intl.formatMessage({ id: "detach_inspection" })}
              data-testid="detach-inspection"
              onClick={detach}
            >
              <IconAtom iconID="#it-external-link" className="icon-sm" />
            </button>
          )}
          <button
            type="button"
            className="btn btn-icon btn-sm"
            aria-label={intl.formatMessage({ id: "close_inspection" })}
            title={intl.formatMessage({ id: "close_inspection" })}
            onClick={closeSidebar}
          >
            <IconAtom iconID="#it-close" className="icon-sm" />
          </button>
        </div>
      </div>
      <div className={styles.body}>
        {dataPresent ? (
          isNode(currentContextMenu) ? (
            <NodeMenuAtom
              data={currentContextMenu as GraphNode}
              onNodesRemove={onNodesRemove}
              onNodesAdd={onNodesAdd}
              onEdgeAdd={(node: string) =>
                onEdgeAdd(currentContextMenu.id, node)
              }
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
      </div>
      <div className={styles.actions}>
        <Button
          text={<FormattedMessage id="delete_element" />}
          iconID="#it-delete"
          btnClassName="btn-danger btn-sm"
          action={() => {
            if (!dataPresent || !currentContextMenu) return;
            if (isNode(currentContextMenu))
              onNodesRemove([currentContextMenu.id]);
            else onEdgeRemove(currentContextMenu.id);
            closeSidebar();
          }}
        />
        {dataPresent && currentContextMenu && !isNode(currentContextMenu) && (
          <Button
            text={<FormattedMessage id="select_linked_entity" />}
            iconID="#it-pin"
            btnClassName="btn-primary btn-sm"
            action={() => onSelection((currentContextMenu as GraphEdge).target)}
          />
        )}
      </div>
    </div>
  );

  return (
    <>
      <div
        className={`${styles.dock} ${popped ? styles.dockNotice : ""} ${
          dragging ? styles.resizing : ""
        }`}
        style={popped ? undefined : { width }}
        hidden={!sidebarVisible}
        data-inspection-dock=""
      >
        {popped && (
          <div className={styles.notice}>
            <p>
              <FormattedMessage id="inspection_detached" />
            </p>
            <div className={styles.noticeActions}>
              <button
                type="button"
                className="btn btn-icon btn-sm"
                aria-label={intl.formatMessage({ id: "dock_inspection" })}
                title={intl.formatMessage({ id: "dock_inspection" })}
                data-testid="dock-inspection-notice"
                onClick={dock}
              >
                <IconAtom iconID="#it-minimize" className="icon-sm" />
              </button>
              <button
                type="button"
                className="btn btn-icon btn-sm"
                aria-label={intl.formatMessage({
                  id: "close_inspection",
                })}
                title={intl.formatMessage({ id: "close_inspection" })}
                onClick={closeSidebar}
              >
                <IconAtom iconID="#it-close" className="icon-sm" />
              </button>
            </div>
          </div>
        )}
        <div ref={setSlot} className={styles.slot} />
        {sidebarVisible && !popped && (
          <div
            className={styles.resizer}
            role="separator"
            aria-orientation="vertical"
            aria-label={intl.formatMessage({ id: "resize_inspection" })}
            aria-valuemin={INSPECTION_MIN_WIDTH}
            aria-valuemax={maxWidth}
            aria-valuenow={Math.round(width)}
            tabIndex={0}
            data-testid="inspection-resizer"
            onPointerDown={onResizeStart}
            onPointerMove={onResizeMove}
            onPointerUp={(event) =>
              endDrag(event.currentTarget, event.pointerId)
            }
            onPointerCancel={(event) =>
              endDrag(event.currentTarget, event.pointerId)
            }
            onLostPointerCapture={() => endDrag()}
            onKeyDown={onResizeKeyDown}
          />
        )}
      </div>
      {target ? createPortal(panel, target) : null}
    </>
  );
};
