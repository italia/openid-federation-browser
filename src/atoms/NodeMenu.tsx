import React from "react";
import { AccordionAtom } from "./Accordion";
import { JWTViewer, SchemaStatus } from "./JWTViewer";
import { InfoView } from "../atoms/InfoView";
import { GraphNode } from "../lib/graph-data/types";
import { PaginatedListAtom } from "../atoms/PaginatedList";
import { EntityItemsView, EntityListActions } from "./EntityItemRender";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_ENTITY_CONFIGURATION_SCHEMA,
  entityConfigurationSchemaOptions,
  validateEntityConfigurationSchema,
  validateHeaderEntityConfiguration,
  validateHeaderTrustMark,
  validateTrustMark,
} from "../lib/openid-federation/schema";
import { FormattedMessage } from "react-intl";
import { SubAdvanceFiltersAtom } from "./SubAdvanceFilters";
import { TrustMarkListing } from "./TrustMarkListing";
import { getEntityTypes } from "../lib/openid-federation/utils";
import { trustMarkIdentifier } from "../lib/openid-federation/trustChain";
import {
  cleanEntityID,
  fmtValidity,
  timestampToLocaleString,
} from "../lib/utils";
import style from "../css/ContextMenu.module.css";
import { ModalErrorHandler } from "../lib/errors";
import { revealFilter } from "../lib/graph-view/project";

export interface NodeMenuProps {
  data: GraphNode;
  onNodesAdd: (nodes: string[], descend?: boolean) => void;
  onNodesRemove: (nodes: string[]) => void;
  onEdgeAdd: (node: string) => void;
  isInDiscoveryQueue: (dep: string) => boolean;
  isDiscovered: (node: string) => boolean;
  isFailed: (node: string) => boolean;
  isDisconnected: (node: string) => boolean;
  onSelection: (node: string) => void;
  onRevealFiltered: (ids: string[]) => void;
  onModalError: ModalErrorHandler;
}

export const NodeMenuAtom = ({
  data,
  onNodesAdd,
  onNodesRemove,
  onEdgeAdd,
  isInDiscoveryQueue,
  isDiscovered,
  isFailed,
  isDisconnected,
  onSelection,
  onRevealFiltered,
  onModalError,
}: NodeMenuProps) => {
  const [federationListEndpoint, setFederationListEndpoint] = useState<
    string | undefined
  >(data.info.ec.payload.metadata?.federation_entity?.federation_list_endpoint);

  const [trustMarkListEndpoint, setTrustMarkListEndpoint] = useState<
    string | undefined
  >(
    data.info.ec.payload.metadata?.federation_entity
      ? data.info.ec.payload.metadata?.federation_entity
          .federation_trust_mark_list_endpoint
      : undefined,
  );

  const [depFilteredItems, setDepFilteredItems] = useState<string[]>([]);
  const [autFilteredItems, setAutFilteredItems] = useState<string[]>([]);
  const [toDiscoverList, setToDiscoverList] = useState<string[]>([]);
  const [filterDiscovered, setFilterDiscovered] = useState(false);
  const [immDependants, setImmDependants] = useState(
    data.info.immDependants || [],
  );
  const [advancedParams, setAdvancedParams] = useState<boolean>(false);
  const [recursiveFetch, setRecursiveFetch] = useState(false);
  const descendRef = useRef(false);
  const [display, setDisplay] = useState(true);
  const [schemaId, setSchemaId] = useState(
    entityConfigurationSchemaOptions.some(
      (option) => option.id === DEFAULT_ENTITY_CONFIGURATION_SCHEMA,
    )
      ? DEFAULT_ENTITY_CONFIGURATION_SCHEMA
      : (entityConfigurationSchemaOptions[0]?.id ??
          DEFAULT_ENTITY_CONFIGURATION_SCHEMA),
  );

  const removeEntities = (entityIDs: string[]) => onNodesRemove(entityIDs);

  const addAllEntities = (dependants: boolean = false) => {
    descendRef.current = dependants && recursiveFetch;
    setToDiscoverList([...(dependants ? depFilteredItems : autFilteredItems)]);
  };

  const addEntities = (entityID: string | string[], descend = false) => {
    const list = Array.isArray(entityID) ? entityID : [entityID];
    const fiteredToDiscovery = list.filter(
      (node) => !isFailed(node) && (descend || !isInDiscoveryQueue(node)),
    );
    descendRef.current = descend;
    setToDiscoverList([...fiteredToDiscovery]);
  };

  const removeAllEntities =
    (subordinate: boolean = false) =>
    () => {
      if (subordinate) {
        removeEntities(
          data.info.immDependants.filter((dep) => isDiscovered(dep)),
        );
      } else {
        const authorityHints = data.info.ec.payload.authority_hints;

        if (!authorityHints) return;

        removeEntities(authorityHints.filter((dep) => isDiscovered(dep)));
      }
    };

  const removeAllSubordinates = removeAllEntities(true);
  const removeAllAuthorityHints = removeAllEntities(false);

  const onFilteredList = (items: string[], dependants: boolean = false) => {
    if (dependants) {
      setDepFilteredItems(items);
    } else {
      setAutFilteredItems(items);
    }
  };

  const immediateFilter = (anchor: string, filterValue: string) =>
    anchor.toLowerCase().includes(filterValue.toLowerCase());

  const selectedSchema = entityConfigurationSchemaOptions.find(
    (option) => option.id === schemaId,
  );

  const validateEC = useCallback(
    async (ec: object): Promise<[boolean, string | undefined]> => {
      const [valid, errors] = await validateEntityConfigurationSchema(
        ec,
        schemaId,
      );
      return [valid && data.info.ec.valid, errors];
    },
    [schemaId, data.info.ec],
  );

  const validateTM = async (
    payload: object,
  ): Promise<[boolean, string | undefined]> => {
    const validation = await validateTrustMark(payload);
    const mark = data.info.trustMarks?.find((tm) => tm.payload === payload);
    return [Boolean(validation[0] && mark?.valid), validation[1]];
  };

  useEffect(() => {
    if (toDiscoverList.length === 0) return;

    const descend = descendRef.current;
    onNodesAdd(
      toDiscoverList.filter((node) => {
        if (isFailed(node)) return false;
        if (descend) return true;
        return !isDiscovered(node);
      }),
      descend,
    );
    return;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toDiscoverList]);

  const discoveredKey = (data.info.immDependants || [])
    .map((dep) => (isDiscovered(dep) ? "1" : "0"))
    .join("");
  const subordinateItems = useMemo(() => {
    const source = immDependants || [];
    if (!filterDiscovered) return source;
    return source.filter((dep) => !isDiscovered(dep));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [immDependants, filterDiscovered, discoveredKey]);

  useEffect(() => () => onRevealFiltered([]), [onRevealFiltered]);

  useEffect(() => {
    onRevealFiltered([]);
    setDisplay(false);
    setTimeout(() => {
      setDisplay(true);
    }, 0);
    setImmDependants(data.info.immDependants);
    setDepFilteredItems(data.info.immDependants || []);
    setAutFilteredItems(data.info.ec.payload.authority_hints || []);
    setToDiscoverList([]);
    setFilterDiscovered(false);
    setAdvancedParams(false);
    setRecursiveFetch(false);
    descendRef.current = false;
    setFederationListEndpoint(
      data.info.ec.payload.metadata?.federation_entity
        ?.federation_list_endpoint,
    );
    setTrustMarkListEndpoint(
      data.info.ec.payload.metadata?.federation_entity
        ?.federation_trust_mark_list_endpoint,
    );
  }, [data, onRevealFiltered]);

  const displayedInfo: [string, React.ReactNode][] = [
    ["entity_id_label", data.info.ec.entity],
    ["federation_entity_type_label", data.info.type],
    ["immediate_subordinate_count_label", data.info.immDependants.length],
    [
      "status_label",
      fmtValidity(data.info.ec.valid, data.info.ec.invalidReason),
    ],
    ["expiring_date_label", timestampToLocaleString(data.info.ec.payload.exp)],
    ["entity_type_label", getEntityTypes(data.info.ec.payload).join(", ")],
  ];

  const logoUri = data.info.ec.payload.metadata?.federation_entity?.logo_uri;
  if (logoUri) {
    displayedInfo.push([
      "logo",
      <img
        key="logo"
        src={logoUri}
        alt=""
        style={{ maxHeight: "50px", maxWidth: "150px" }}
      />,
    ]);
  }

  return (
    <>
      <div className="row" data-testid="node-context-sidebar">
        <div className="accordion">
          {display && (
            <AccordionAtom
              accordinId="info-details"
              labelId="node_info"
              show={true}
              hiddenElement={
                <InfoView
                  id={`${data.info.ec.entity}-view`}
                  infos={displayedInfo}
                />
              }
            />
          )}
          {data.info.ec.payload.authority_hints &&
            data.info.ec.payload.authority_hints.length > 0 && (
              <AccordionAtom
                accordinId="hauthority-hints-list"
                labelId="authority_hints_list"
                hiddenElement={
                  <EntityListActions
                    isInDiscoveryQueue={isInDiscoveryQueue}
                    addEntities={addEntities}
                    addFilteredEntities={() => addAllEntities()}
                    onNodesRemove={onNodesRemove}
                    removeAllEntities={removeAllAuthorityHints}
                    isFailed={isFailed}
                    onSelection={onSelection}
                    isDisconnected={isDisconnected}
                    isDiscovered={isDiscovered}
                    onEdgeAdd={onEdgeAdd}
                  >
                    <PaginatedListAtom
                      items={data.info.ec.payload.authority_hints}
                      itemsPerPage={5}
                      ItemsRenderer={EntityItemsView}
                      filterFn={immediateFilter}
                      onItemsFiltered={(f) => onFilteredList(f, false)}
                    />
                  </EntityListActions>
                }
              />
            )}
          {(data.info.immDependants?.length ?? 0) > 0 && (
            <AccordionAtom
              accordinId="immediate-subordinates-list"
              labelId="subordinate_list"
              hiddenElement={
                <>
                  <div style={{ width: "100%", paddingLeft: "8px" }}>
                    <div className="toggles">
                      <label
                        htmlFor="filteredToggle"
                        className={style.contextAccordinText}
                      >
                        <FormattedMessage id="filter_discovered" />
                        <input
                          type="checkbox"
                          id="filteredToggle"
                          checked={filterDiscovered}
                          onChange={() => {
                            if (filterDiscovered)
                              setImmDependants(data.info.immDependants || []);
                            setFilterDiscovered(!filterDiscovered);
                          }}
                        />
                        <span className="lever"></span>
                      </label>
                    </div>

                    <div className={`${style.contextAccordinText}`}>
                      <input
                        className="form-check-input"
                        type="checkbox"
                        onChange={(e) => setAdvancedParams(e.target.checked)}
                        id="intermediate"
                      />
                      <label
                        className="form-check-label"
                        htmlFor="intermediate"
                        style={{ padding: "0 0.75rem" }}
                      >
                        <FormattedMessage id="advanced_filters" />
                      </label>
                    </div>

                    {advancedParams && (
                      <SubAdvanceFiltersAtom
                        id="subordinate-advance-search"
                        subordinateUrl={federationListEndpoint || ""}
                        originalList={data.info.immDependants}
                        onListChange={setImmDependants}
                        showModalError={onModalError}
                      />
                    )}
                  </div>
                  <EntityListActions
                    isInDiscoveryQueue={isInDiscoveryQueue}
                    addEntities={(ids) => addEntities(ids, recursiveFetch)}
                    addFilteredEntities={() => addAllEntities(true)}
                    recursiveFetch={recursiveFetch}
                    onRecursiveFetchChange={setRecursiveFetch}
                    onNodesRemove={onNodesRemove}
                    removeAllEntities={removeAllSubordinates}
                    isFailed={isFailed}
                    onSelection={onSelection}
                    isDisconnected={isDisconnected}
                    isDiscovered={isDiscovered}
                    onEdgeAdd={onEdgeAdd}
                  >
                    <PaginatedListAtom
                      items={subordinateItems}
                      itemsPerPage={5}
                      ItemsRenderer={EntityItemsView}
                      filterFn={immediateFilter}
                      onItemsFiltered={(items, query) => {
                        onFilteredList(items, true);
                        onRevealFiltered(revealFilter(query, items));
                      }}
                    />
                  </EntityListActions>
                </>
              }
            />
          )}
          <AccordionAtom
            accordinId="entity-configuration"
            labelId="entity_configuration_data"
            hiddenElement={
              <JWTViewer
                key={`jwt-${data.info.ec.entity}`}
                id="entity-configuration-view"
                raw={data.info.ec.jwt}
                decodedPayload={data.info.ec.payload as object}
                decodedHeader={data.info.ec.header as object}
                layout="sections"
                showValidation={false}
              />
            }
          />
          <AccordionAtom
            accordinId="entity-configuration-checks"
            labelId="entity_configuration_checks"
            hiddenElement={
              <div className="container py-2">
                <div className="px-2 pt-2">
                  <div className="select-wrapper mb-2">
                    <label htmlFor="entity-configuration-schema">
                      <FormattedMessage id="entity_configuration_schema" />
                    </label>
                    <select
                      id="entity-configuration-schema"
                      value={schemaId}
                      data-testid="entity-configuration-schema-select"
                      onChange={(event) => setSchemaId(event.target.value)}
                    >
                      {entityConfigurationSchemaOptions.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <SchemaStatus
                  key={`ec-checks-${data.info.ec.entity}-${schemaId}`}
                  id="entity-configuration-checks"
                  decodedPayload={data.info.ec.payload as object}
                  decodedHeader={data.info.ec.header as object}
                  validationFn={validateEC}
                  headerValidationFn={validateHeaderEntityConfiguration}
                  schemaUrl={selectedSchema?.url}
                  headerSchemaUrl={
                    import.meta.env.VITE_ENTITY_HEADER_SCHEMA || undefined
                  }
                />
              </div>
            }
          />
          {data.info.trustMarks && (
            <AccordionAtom
              accordinId="trust-marks"
              labelId="trust_marks"
              hiddenElement={
                <>
                  {data.info.trustMarks.map((tm, i) => (
                    <div
                      key={i}
                      style={{ padding: "12px 12px" }}
                      data-testid="trust-mark"
                    >
                      <AccordionAtom
                        key={i}
                        accordinId={`trust-mark-${i}`}
                        label={trustMarkIdentifier({ id: tm.id }, tm.payload)}
                        hiddenElement={
                          <JWTViewer
                            id={`trust-mark-${i}-view`}
                            raw={tm.jwt}
                            decodedPayload={tm.payload as object}
                            decodedHeader={tm.header as object}
                            validationFn={validateTM}
                            headerValidationFn={validateHeaderTrustMark}
                            schemaUrl={`${import.meta.env.VITE_TRUST_MARK_SCHEMA}`}
                            headerSchemaUrl={`${import.meta.env.VITE_ENTITY_HEADER_SCHEMA}`}
                          />
                        }
                      />
                    </div>
                  ))}
                </>
              }
            />
          )}
          {trustMarkListEndpoint && (
            <AccordionAtom
              accordinId="trust-marks-list"
              labelId="trust_marks_listing_endpoint"
              hiddenElement={
                <TrustMarkListing
                  id="trust-mark-listing"
                  trustMarkListUrl={trustMarkListEndpoint}
                  onModalError={onModalError}
                />
              }
            />
          )}
        </div>
        <div className="col-12">
          {data.info.istanciatedFrom &&
            !data.info.ec.payload.authority_hints?.some(
              (ah) =>
                cleanEntityID(ah) === cleanEntityID(data.info.istanciatedFrom!),
            ) && (
              <div className="alert alert-warning" role="alert">
                <FormattedMessage id="entity_instanciated_from_authority_hint" />
              </div>
            )}
        </div>
      </div>
    </>
  );
};
