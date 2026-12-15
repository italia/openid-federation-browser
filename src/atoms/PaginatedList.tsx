import React, { useEffect, useState } from "react";
import ReactPaginate from "react-paginate";
import style from "../css/ContextMenu.module.css";
import { FormattedMessage, useIntl } from "react-intl";
import { IconAtom } from "./Icon";

export interface PaginatedListAtomProps {
  itemsPerPage: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  items: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onItemsFiltered?: (items: any[], query: string) => void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ItemsRenderer: React.ComponentType<{ items: any[] }>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  filterFn: ((item: any, filterValue: string) => boolean) | undefined;
  filterPlaceholderId?: string;
  wrapperClassName?: string;
}

export const PaginatedListAtom = ({
  itemsPerPage,
  items,
  ItemsRenderer,
  filterFn,
  onItemsFiltered,
  filterPlaceholderId = "filter_subordinates_by_entity_id",
  wrapperClassName = "it-list-wrapper container",
}: PaginatedListAtomProps) => {
  const intl = useIntl();
  const [itemOffset, setItemOffset] = useState(0);
  const [searchValue, setSearchValue] = useState("");
  const [currentItems, setCurrentItems] = useState(items);
  const [pageCount, setPageCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);

  const handlePageClick = (event: { selected: number }) => {
    const newOffset = (event.selected * itemsPerPage) % items.length;
    setCurrentPage(event.selected);
    setItemOffset(newOffset);
  };

  const changeSearchValue = (e: React.ChangeEvent<HTMLInputElement>) =>
    setSearchValue(e.target.value);

  useEffect(
    () => {
      const endOffset = itemOffset + itemsPerPage;
      const filteredItems = filterFn
        ? items.filter((item) => filterFn(item, searchValue))
        : items;
      const currentItems = filteredItems.slice(itemOffset, endOffset);
      const pageCount = Math.ceil(filteredItems.length / itemsPerPage);

      setCurrentItems(currentItems);
      setPageCount(pageCount);
      setCurrentPage(
        pageCount === 0 ? 0 : Math.min(currentPage, pageCount - 1),
      );
      setItemOffset(
        pageCount === 0
          ? 0
          : Math.min(itemOffset, (pageCount - 1) * itemsPerPage),
      );
      if (onItemsFiltered) onItemsFiltered(filteredItems, searchValue);
    },

    // eslint-disable-next-line react-hooks/exhaustive-deps
    [searchValue, itemOffset, items],
  );

  useEffect(() => {
    setSearchValue("");
    handlePageClick({ selected: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  return (
    <div className={wrapperClassName} style={{ width: "100%" }}>
      {filterFn && (
        <div className="row justify-content-md-start">
          <div className="col-md-12">
            <input
              type="text"
              className={`form-control ${style.contextAccordinText}`}
              id="list-filter"
              placeholder={intl.formatMessage({ id: filterPlaceholderId })}
              onChange={changeSearchValue}
              value={searchValue}
            />
          </div>
        </div>
      )}
      <div className="row justify-content-md-start pt-4">
        <div className="col">
          <ItemsRenderer items={currentItems} />
        </div>
      </div>
      <div className="row justify-content-md-center pt-4">
        <div className="col-md-auto">
          <ReactPaginate
            containerClassName="pagination"
            pageClassName="page-item"
            pageLinkClassName="page-link"
            breakLabel="..."
            onPageChange={handlePageClick}
            pageRangeDisplayed={3}
            pageCount={pageCount}
            renderOnZeroPageCount={null}
            forcePage={pageCount > 0 ? currentPage : undefined}
            previousLabel={
              <span>
                <IconAtom
                  iconID="#it-chevron-left"
                  className="icon icon-primary"
                  style={{ width: "48px", height: "48px" }}
                />
              </span>
            }
            nextLabel={
              <span>
                <IconAtom
                  iconID="#it-chevron-right"
                  className="icon icon-primary"
                  style={{ width: "48px", height: "48px" }}
                />
              </span>
            }
          />
        </div>
      </div>
      <div
        className={`row justify-content-md-center ${style.contextAccordinText}`}
      >
        <FormattedMessage id="current_page" />: {currentPage + 1} / {pageCount}
      </div>
    </div>
  );
};
