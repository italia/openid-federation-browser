import React from "react";
import trustChainList from "../assets/trustAnchorsList.json";
import { PaginatedListAtom } from "../atoms/PaginatedList";
import { IconAtom } from "../atoms/Icon";
import style from "../css/ContextMenu.module.css";
import bodyStyle from "../css/BodyComponent.module.css";
import { useNavigate } from "react-router-dom";
import { truncateMiddle } from "../lib/utils";

export const AnchorList = ({ embedded = false }: { embedded?: boolean }) => {
  const navigate = useNavigate();

  const ItemsRenderer = ({
    items,
  }: {
    items: { name: string; url: string }[];
  }) => {
    return (
      <ul style={{ listStyleType: "none" }}>
        {items &&
          items.map((d) => (
            <li key={d.url}>
              <div className="row justify-content-md-start">
                <div className="col-md-auto">
                  <button
                    className={`btn btn-icon btn-sm py-0 px-1 btn-primary`}
                    title="Load"
                    aria-label="Load"
                    onClick={() => {
                      sessionStorage.setItem(
                        "trustAnchorUrl",
                        JSON.stringify({ url: d.url, searchType: "anchor" }),
                      );
                      sessionStorage.removeItem("currentSession");
                      sessionStorage.removeItem("currentSessionName");
                      window.dispatchEvent(new Event("trustAnchorUrl"));
                      navigate("/graphView", { replace: true });
                    }}
                  >
                    <IconAtom
                      iconID="#it-plus"
                      className="icon-xs icon-white"
                      isRounded={false}
                    />
                    <span className={style.contextAccordinButton}>Add</span>
                  </button>
                </div>
                <div className={`col-md-auto ${style.contextAccordinText}`}>
                  {d.name} - {truncateMiddle(d.url, 38)}
                </div>
              </div>
            </li>
          ))}
      </ul>
    );
  };

  const trustAnchorFilter = (
    anchor: { name: string; url: string },
    filterValue: string,
  ) => {
    const query = filterValue.toLowerCase();
    return (
      anchor.name.toLowerCase().includes(query) ||
      anchor.url.toLowerCase().includes(query)
    );
  };

  const list = (
    <PaginatedListAtom
      itemsPerPage={5}
      items={trustChainList}
      ItemsRenderer={ItemsRenderer}
      filterFn={trustAnchorFilter}
      filterPlaceholderId="filter_catalog_trust_anchors"
      wrapperClassName={embedded ? "it-list-wrapper" : undefined}
    />
  );

  if (embedded) return list;

  return <div className={bodyStyle.bodyElement}>{list}</div>;
};
