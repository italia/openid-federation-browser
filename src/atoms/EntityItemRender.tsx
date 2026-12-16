import React, { useContext } from "react";
import { useIntl } from "react-intl";
import { Button } from "./Button";
import { IconAtom } from "./Icon";
import { truncateMiddle } from "../lib/utils";
import style from "../css/ContextMenu.module.css";

export interface EntityItemsRendererProps {
  isInDiscoveryQueue: (dep: string) => boolean;
  onNodesRemove: (dep: string[]) => void;
  addEntities: (dep: string | string[]) => void;
  addFilteredEntities: () => void;
  removeAllEntities: () => void;
  isFailed: (node: string) => boolean;
  isDiscovered: (node: string) => boolean;
  onSelection: (node: string) => void;
  isDisconnected: (node: string) => boolean;
  onEdgeAdd: (node: string) => void;
  recursiveFetch?: boolean;
  onRecursiveFetchChange?: (enabled: boolean) => void;
}

const EntityListActionsContext =
  React.createContext<EntityItemsRendererProps | null>(null);

// One component type for every list. A new type on each parent render makes
// React throw the rows away, and Cypress then clicks a button that is gone.
export const EntityListActions = ({
  children,
  ...actions
}: EntityItemsRendererProps & { children: React.ReactNode }) => (
  <EntityListActionsContext.Provider value={actions}>
    {children}
  </EntityListActionsContext.Provider>
);

export const EntityItemsView = ({ items }: { items: string[] }) => {
  const actions = useContext(EntityListActionsContext);
  const intl = useIntl();
  if (!actions) {
    throw new Error(
      "EntityItemsView must be rendered inside EntityListActions",
    );
  }

  const {
    isInDiscoveryQueue,
    onNodesRemove,
    addEntities,
    addFilteredEntities,
    removeAllEntities,
    isFailed,
    isDiscovered,
    onSelection,
    isDisconnected,
    onEdgeAdd,
    recursiveFetch,
    onRecursiveFetchChange,
  } = actions;

  const getButtonColor = (dep: string) => {
    if (isFailed(dep)) return "btn-secondary";

    if (isDiscovered(dep)) {
      if (isDisconnected(dep)) return "btn-warning";
      return "btn-danger";
    }

    return "btn-success";
  };

  const getButtonIcon = (dep: string) => {
    if (isFailed(dep)) return "#it-warning";

    if (isDiscovered(dep)) {
      if (isDisconnected(dep)) return "#it-plug";
      return "#it-minus";
    }

    return "#it-plus";
  };

  const getButtonAction = (dep: string): (() => void) => {
    if (isFailed(dep)) return () => {};

    if (isDiscovered(dep)) {
      if (isDisconnected(dep)) return () => onEdgeAdd(dep);
      return () => onNodesRemove([dep]);
    }

    return () => addEntities(dep);
  };

  const notDiscoverdNumber = items.filter((i) => !isDiscovered(i)).length;
  const discoveryLabel = intl.formatMessage({ id: "discovery" });
  const highlightLabel = intl.formatMessage({ id: "highlight" });
  const removeLabel = intl.formatMessage({ id: "remove" });

  return (
    <>
      <ul style={{ listStyleType: "none", paddingLeft: "0.8rem" }}>
        {items &&
          items.map((dep) => (
            <li
              key={dep}
              className="it-list-item pt-2"
              data-testid="entity-item"
              style={{ width: "auto", height: "auto" }}
            >
              <div className="row justify-content-md-start">
                <div className="col-md-auto">
                  {isInDiscoveryQueue(dep) ? (
                    <div className="progress-spinner progress-spinner-double size-sm progress-spinner-active">
                      <span className="visually-hidden">
                        {intl.formatMessage({ id: "loading" })}
                      </span>
                    </div>
                  ) : (
                    <Button
                      test_id="add-remove-entities-button"
                      action={getButtonAction(dep)}
                      iconID={getButtonIcon(dep)}
                      btnClassName={`btn-sm py-0 px-1 ${getButtonColor(dep)}`}
                      title={removeLabel}
                      ariaLabel={removeLabel}
                      disabled={isFailed(dep)}
                    />
                  )}
                </div>
                <div className="col-md-auto">
                  <Button
                    test_id="highlight-entities-button"
                    action={() => onSelection(dep)}
                    iconID="#it-pin"
                    btnClassName="btn-sm py-0 px-1 btn-primary"
                    title={highlightLabel}
                    ariaLabel={highlightLabel}
                    disabled={!isDiscovered(dep)}
                  />
                </div>
                <div className="col-md-auto">
                  <span
                    className={style.contextAccordinText}
                    style={{ whiteSpace: "nowrap" }}
                  >
                    {truncateMiddle(dep, 42)}
                  </span>
                </div>
              </div>
            </li>
          ))}
      </ul>
      <div className="container justify-content-md-between">
        <div className="row">
          <div className="col-md-auto">
            <Button
              id="add-all-entities-button"
              action={() => addEntities(items)}
              iconID="#it-plus"
              btnClassName="btn-sm py-0 px-1 btn-primary"
              title={discoveryLabel}
              ariaLabel={discoveryLabel}
              text={intl.formatMessage(
                { id: "add_all_in_page" },
                { count: notDiscoverdNumber },
              )}
              disabled={notDiscoverdNumber === 0}
            />
          </div>
          <div className="col-md-auto">
            <Button
              id="remove-all-entities-button"
              action={removeAllEntities}
              iconID="#it-restore"
              btnClassName="btn-sm py-0 px-1 btn-danger"
              title={discoveryLabel}
              ariaLabel={discoveryLabel}
              text={intl.formatMessage({ id: "remove_all" })}
            />
          </div>
          <div className="col-md-auto">
            <Button
              id="add-filtered-entities-button"
              action={addFilteredEntities}
              iconID="#it-plus-circle"
              btnClassName="btn-sm py-0 px-1 btn-outline-primary"
              iconClassName="icon-xs icon-primary"
              title={discoveryLabel}
              ariaLabel={discoveryLabel}
              text={intl.formatMessage({ id: "add_all_filtered" })}
            />
          </div>
        </div>
        {onRecursiveFetchChange && (
          <div className={`row mt-2 ${style.contextAccordinText}`}>
            <div className="col-12">
              <input
                className="form-check-input"
                type="checkbox"
                id="recursive-fetch-toggle"
                checked={recursiveFetch ?? false}
                onChange={(event) =>
                  onRecursiveFetchChange(event.target.checked)
                }
              />
              <label
                className="form-check-label"
                htmlFor="recursive-fetch-toggle"
                style={{ padding: "0 0.75rem" }}
              >
                {intl.formatMessage({ id: "enable_recursive_fetch" })}
              </label>
              <button
                type="button"
                className="btn btn-icon btn-xs py-0 px-1"
                title={intl.formatMessage({ id: "recursive_fetch_help" })}
                aria-label={intl.formatMessage({ id: "recursive_fetch_help" })}
                data-testid="recursive-fetch-help"
              >
                <IconAtom iconID="#it-help-circle" className="icon-xs" />
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
