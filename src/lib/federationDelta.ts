import { LoggedErrorInput } from "./errors";
import { NodeInfo } from "./openid-federation/types";
import { cleanEntityID } from "./utils";

export interface TrustMarkFingerprint {
  id: string;
  valid: boolean;
}

export interface EntityFingerprint {
  jwt: string;
  iat?: number;
  exp?: number;
  type: string;
  authorityHints: string[];
  immDependants: string[];
  trustMarks: TrustMarkFingerprint[];
  federationMetadata: string;
  providerMetadata: string;
  jwks: string;
}

export type DeltaKind =
  | "entity_added"
  | "entity_removed"
  | "configuration_updated"
  | "subordinate_added"
  | "subordinate_removed"
  | "trust_mark_added"
  | "trust_mark_removed"
  | "trust_mark_invalid"
  | "statement_updated"
  | "summary";

export interface DeltaEvent {
  kind: DeltaKind;
  entity?: string;
  detail?: string;
  /** The other entity in a subordinate change, usually the parent. */
  related?: string;
  added?: number;
  removed?: number;
  changed?: number;
}

export interface DeltaEdge {
  id: string;
  source: string;
  target: string;
}

export interface DeltaTally {
  added: Set<string>;
  removed: Set<string>;
  changed: Set<string>;
}

export type DeltaText = (
  id: string,
  values?: Record<string, string | number>,
) => string;

const MESSAGE: Record<Exclude<DeltaKind, "summary">, string> = {
  entity_added: "update_entity_added",
  entity_removed: "update_entity_removed",
  configuration_updated: "update_configuration_updated",
  subordinate_added: "update_subordinate_added",
  subordinate_removed: "update_subordinate_removed",
  trust_mark_added: "update_trust_mark_added",
  trust_mark_removed: "update_trust_mark_removed",
  trust_mark_invalid: "update_trust_mark_invalid",
  statement_updated: "update_statement_updated",
};

const stable = (value: unknown) => {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return "";
  }
};

const sortedIds = (ids: readonly string[] | undefined) =>
  [...(ids ?? [])]
    .map((id) => cleanEntityID(id))
    .filter(Boolean)
    .sort();

const sameMembers = (left: readonly string[], right: readonly string[]) => {
  if (left.length !== right.length) return false;
  const seen = new Set(right);
  return left.every((item) => seen.has(item));
};

export const fingerprintOf = (info: NodeInfo): EntityFingerprint => {
  const payload = info.ec?.payload;
  const kids = (payload?.jwks?.keys ?? [])
    .map((key) => (typeof key.kid === "string" ? key.kid : ""))
    .filter(Boolean)
    .sort();
  const trustMarks = (info.trustMarks ?? [])
    .map((mark) => ({ id: mark.id, valid: mark.valid }))
    .filter((mark) => mark.id !== "")
    .sort((left, right) => left.id.localeCompare(right.id));

  return {
    jwt: info.ec?.jwt ?? "",
    iat: payload?.iat,
    exp: payload?.exp,
    type: info.type,
    authorityHints: sortedIds(payload?.authority_hints),
    immDependants: sortedIds(info.immDependants),
    trustMarks,
    federationMetadata: stable(payload?.metadata?.federation_entity),
    providerMetadata: stable(payload?.metadata?.openid_provider),
    jwks: stable(kids),
  };
};

export const diffEntity = (
  entity: string,
  before: EntityFingerprint,
  after: EntityFingerprint,
): DeltaEvent[] => {
  const events: DeltaEvent[] = [];
  const detail: string[] = [];
  if (before.jwt !== after.jwt) detail.push("jwt");
  if (before.iat !== after.iat)
    detail.push(`iat: ${before.iat ?? ""} → ${after.iat ?? ""}`);
  if (before.exp !== after.exp)
    detail.push(`exp: ${before.exp ?? ""} → ${after.exp ?? ""}`);
  if (before.type !== after.type)
    detail.push(`type: ${before.type} → ${after.type}`);
  if (before.federationMetadata !== after.federationMetadata)
    detail.push("federation_entity");
  if (before.providerMetadata !== after.providerMetadata)
    detail.push("openid_provider");
  if (before.jwks !== after.jwks) detail.push("jwks");
  if (!sameMembers(before.authorityHints, after.authorityHints))
    detail.push("authority_hints");

  const beforeMarks = new Map(
    before.trustMarks.map((mark) => [mark.id, mark.valid]),
  );
  const afterMarks = new Map(
    after.trustMarks.map((mark) => [mark.id, mark.valid]),
  );
  for (const [id, valid] of afterMarks) {
    if (!beforeMarks.has(id)) {
      events.push({ kind: "trust_mark_added", entity, detail: id });
      continue;
    }
    const previous = beforeMarks.get(id);
    if (previous && !valid)
      events.push({ kind: "trust_mark_invalid", entity, detail: id });
    else if (previous === false && valid) detail.push(`trust mark ${id} valid`);
  }
  for (const id of beforeMarks.keys()) {
    if (!afterMarks.has(id))
      events.push({ kind: "trust_mark_removed", entity, detail: id });
  }

  if (detail.length > 0) {
    events.unshift({
      kind: "configuration_updated",
      entity,
      detail: detail.join("\n"),
    });
  }
  return events;
};

/** Ids that joined or left a parent’s subordinate list. */
export const membershipDelta = (
  current: readonly string[],
  next: readonly string[],
) => {
  const have = new Set(current.map((id) => cleanEntityID(id)).filter(Boolean));
  const want = new Set(next.map((id) => cleanEntityID(id)).filter(Boolean));
  return {
    added: [...want].filter((id) => !have.has(id)),
    removed: [...have].filter((id) => !want.has(id)),
  };
};

/**
 * Drop `parent → child`. The child and descendants stay when another parent
 * outside the dropped set still points at them. The cut edge is always dropped.
 */
export const pruneDetached = (
  edges: readonly DeltaEdge[],
  parentId: string,
  childId: string,
): { dropNodes: string[]; dropEdges: string[] } => {
  const parent = cleanEntityID(parentId);
  const child = cleanEntityID(childId);
  const cutIds = edges
    .filter(
      (edge) =>
        cleanEntityID(edge.source) === parent &&
        cleanEntityID(edge.target) === child,
    )
    .map((edge) => edge.id);
  const cut = new Set(cutIds);
  const remaining = edges.filter((edge) => !cut.has(edge.id));
  const parentsOf = new Map<string, string[]>();
  const childrenOf = new Map<string, DeltaEdge[]>();
  for (const edge of remaining) {
    const source = cleanEntityID(edge.source);
    const target = cleanEntityID(edge.target);
    const incoming = parentsOf.get(target) ?? [];
    incoming.push(source);
    parentsOf.set(target, incoming);
    const outgoing = childrenOf.get(source) ?? [];
    outgoing.push(edge);
    childrenOf.set(source, outgoing);
  }

  if ((parentsOf.get(child) ?? []).length > 0)
    return { dropNodes: [], dropEdges: cutIds };

  const dropNodes = new Set<string>();
  const dropEdges = new Set<string>(cutIds);
  const stack = [child];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (dropNodes.has(id)) continue;
    if (id !== child) {
      const incoming = (parentsOf.get(id) ?? []).filter(
        (source) => !dropNodes.has(source),
      );
      if (incoming.length > 0) continue;
    }
    dropNodes.add(id);
    for (const edge of childrenOf.get(id) ?? []) {
      dropEdges.add(edge.id);
      stack.push(cleanEntityID(edge.target));
    }
  }

  for (const edge of remaining) {
    if (
      dropNodes.has(cleanEntityID(edge.source)) ||
      dropNodes.has(cleanEntityID(edge.target))
    )
      dropEdges.add(edge.id);
  }

  return { dropNodes: [...dropNodes], dropEdges: [...dropEdges] };
};

export const trackDelta = (tally: DeltaTally, event: DeltaEvent) => {
  if (event.kind === "summary") return;
  const entity = event.entity ? cleanEntityID(event.entity) : "";
  if (event.kind === "entity_added") {
    if (!entity) return;
    tally.added.add(entity);
    tally.removed.delete(entity);
    tally.changed.delete(entity);
    return;
  }
  if (event.kind === "entity_removed") {
    if (!entity) return;
    tally.removed.add(entity);
    tally.added.delete(entity);
    tally.changed.delete(entity);
    return;
  }
  const counted =
    event.kind === "subordinate_added" || event.kind === "subordinate_removed"
      ? event.related
      : event.entity;
  const key = counted ? cleanEntityID(counted) : "";
  if (!key || tally.added.has(key) || tally.removed.has(key)) return;
  tally.changed.add(key);
};

export const formatDelta = (
  event: DeltaEvent,
  format: DeltaText,
): LoggedErrorInput => {
  if (event.kind === "summary") {
    const added = event.added ?? 0;
    const removed = event.removed ?? 0;
    const changed = event.changed ?? 0;
    const id =
      added + removed + changed === 0 ? "update_unchanged" : "update_summary";
    const message = format(id, { added, removed, changed });
    return { source: "update", message, detail: message };
  }

  const message = format(MESSAGE[event.kind]);
  return {
    source: "update",
    entity: event.entity,
    message,
    detail: event.detail || event.related || message,
  };
};
