import { describe, expect, it } from "vitest";
import { EntityType, NodeInfo } from "./openid-federation/types";
import {
  DeltaTally,
  diffEntity,
  fingerprintOf,
  formatDelta,
  membershipDelta,
  pruneDetached,
  trackDelta,
} from "./federationDelta";

const info = (patch: Partial<NodeInfo> = {}): NodeInfo =>
  ({
    type: EntityType.Intermediate,
    immDependants: ["https://leaf.example"],
    ec: {
      entity: "https://anchor.example",
      jwt: "jwt-a",
      subordinates: {},
      payload: {
        iat: 10,
        exp: 20,
        authority_hints: [],
        metadata: {
          federation_entity: { organization_name: "Anchor" },
          openid_provider: { issuer: "https://anchor.example" },
        },
        jwks: { keys: [{ kid: "k1" }] },
      },
    },
    trustMarks: [{ id: "https://mark.example", valid: true }],
    ...patch,
  }) as unknown as NodeInfo;

const tally = (): DeltaTally => ({
  added: new Set(),
  removed: new Set(),
  changed: new Set(),
});

describe("fingerprintOf and diffEntity", () => {
  it("reports nothing when the entity is unchanged", () => {
    const before = fingerprintOf(info());
    const after = fingerprintOf(info());
    expect(diffEntity("https://anchor.example", before, after)).toEqual([]);
  });

  it("reports a configuration change when the jwt, metadata, hints or type change", () => {
    const before = fingerprintOf(info());
    const after = fingerprintOf(
      info({
        type: EntityType.Leaf,
        ec: {
          entity: "https://anchor.example",
          jwt: "jwt-b",
          subordinates: {},
          payload: {
            iat: 11,
            exp: 30,
            authority_hints: ["https://hint.example"],
            metadata: {
              federation_entity: { organization_name: "Renamed" },
              openid_provider: { issuer: "https://other.example" },
            },
            jwks: { keys: [{ kid: "k2" }] },
          },
        },
      } as unknown as Partial<NodeInfo>),
    );

    const events = diffEntity("https://anchor.example", before, after);
    expect(events.map((event) => event.kind)).toEqual([
      "configuration_updated",
    ]);
    expect(events[0]?.detail).toContain("jwt");
    expect(events[0]?.detail).toContain("iat: 10 → 11");
    expect(events[0]?.detail).toContain("exp: 20 → 30");
    expect(events[0]?.detail).toContain("federation_entity");
    expect(events[0]?.detail).toContain("openid_provider");
    expect(events[0]?.detail).toContain("jwks");
    expect(events[0]?.detail).toContain("authority_hints");
    expect(events[0]?.detail).toContain(
      `type: ${EntityType.Intermediate} → ${EntityType.Leaf}`,
    );
  });

  it("reports trust marks that appear, disappear or stop being valid", () => {
    const before = fingerprintOf(info());
    const after = fingerprintOf(
      info({
        trustMarks: [
          { id: "https://mark.example", valid: false },
          { id: "https://new.example", valid: true },
        ],
      } as unknown as Partial<NodeInfo>),
    );

    expect(diffEntity("https://anchor.example", before, after)).toEqual([
      {
        kind: "trust_mark_invalid",
        entity: "https://anchor.example",
        detail: "https://mark.example",
      },
      {
        kind: "trust_mark_added",
        entity: "https://anchor.example",
        detail: "https://new.example",
      },
    ]);

    const removed = fingerprintOf(info({ trustMarks: [] }));
    expect(
      diffEntity("https://anchor.example", before, removed).map(
        (event) => event.kind,
      ),
    ).toEqual(["trust_mark_removed"]);
  });

  it("reports a trust mark that becomes valid again as a configuration change", () => {
    const before = fingerprintOf(
      info({
        trustMarks: [{ id: "https://mark.example", valid: false }],
      } as unknown as Partial<NodeInfo>),
    );
    const after = fingerprintOf(info());
    const events = diffEntity("https://anchor.example", before, after);
    expect(events).toEqual([
      {
        kind: "configuration_updated",
        entity: "https://anchor.example",
        detail: "trust mark https://mark.example valid",
      },
    ]);
  });
});

describe("membershipDelta", () => {
  it("ignores a trailing slash when listing joins and leaves", () => {
    expect(
      membershipDelta(
        ["https://kept.example/", "https://gone.example"],
        ["https://kept.example", "https://new.example/"],
      ),
    ).toEqual({
      added: ["https://new.example"],
      removed: ["https://gone.example"],
    });
  });
});

describe("pruneDetached", () => {
  const edges = [
    { id: "a-b", source: "https://a.example", target: "https://b.example" },
    { id: "b-c", source: "https://b.example", target: "https://c.example" },
    { id: "d-c", source: "https://d.example", target: "https://c.example" },
    { id: "a-e", source: "https://a.example", target: "https://e.example" },
    { id: "f-e", source: "https://f.example", target: "https://e.example" },
  ];

  it("keeps a child that still has another parent and drops only the edge", () => {
    expect(
      pruneDetached(edges, "https://a.example", "https://e.example"),
    ).toEqual({
      dropNodes: [],
      dropEdges: ["a-e"],
    });
  });

  it("removes an exclusive descendant and keeps one reached by another parent", () => {
    expect(
      pruneDetached(edges, "https://a.example", "https://b.example/"),
    ).toEqual({
      dropNodes: ["https://b.example"],
      dropEdges: ["a-b", "b-c"],
    });
  });
});

describe("formatDelta", () => {
  const format = (id: string, values?: Record<string, string | number>) =>
    values ? `${id}:${values.added}/${values.removed}/${values.changed}` : id;

  it("formats an update message and a summary", () => {
    expect(
      formatDelta(
        { kind: "entity_added", entity: "https://leaf.example" },
        format,
      ),
    ).toMatchObject({
      source: "update",
      entity: "https://leaf.example",
      message: "update_entity_added",
    });
    expect(
      formatDelta(
        { kind: "summary", added: 1, removed: 2, changed: 3 },
        format,
      ),
    ).toMatchObject({
      source: "update",
      message: "update_summary:1/2/3",
    });
    expect(
      formatDelta({ kind: "summary", added: 0, removed: 0, changed: 0 }, format)
        .message,
    ).toBe("update_unchanged:0/0/0");
  });

  it("counts added, removed and changed entities once", () => {
    const counts = tally();
    trackDelta(counts, {
      kind: "entity_added",
      entity: "https://new.example",
    });
    trackDelta(counts, {
      kind: "subordinate_added",
      entity: "https://new.example",
      related: "https://anchor.example",
    });
    trackDelta(counts, {
      kind: "configuration_updated",
      entity: "https://anchor.example",
    });
    trackDelta(counts, {
      kind: "entity_removed",
      entity: "https://gone.example/",
    });
    trackDelta(counts, {
      kind: "statement_updated",
      entity: "https://gone.example",
    });

    expect([...counts.added]).toEqual(["https://new.example"]);
    expect([...counts.removed]).toEqual(["https://gone.example"]);
    expect([...counts.changed]).toEqual(["https://anchor.example"]);
  });
});
