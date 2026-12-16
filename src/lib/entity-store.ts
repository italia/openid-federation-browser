import {
  clampMessageQueueSize,
  LoggedError,
  MAX_LOGGED_ERRORS,
  retainFilo,
} from "./errors";
import { Graph, GraphEdge, GraphNode } from "./graph-data/types";
import { SessionIndexEdge, SessionIndexNode } from "./graph-view/types";
import { DISCOVERY_CONCURRENCY } from "./openid-federation/requestPool";
import { NodeInfo, SubordianteStatement } from "./openid-federation/types";
import { cleanEntityID } from "./utils";

/** Primary cache holds in-flight fetches. Pinned (open) resources are not evicted. */
export const ENTITY_CACHE_LIMIT = DISCOVERY_CONCURRENCY;

export interface MemoryAccount {
  payloads: number;
  bytes: number;
  open: number;
}

/** IndexedDB record counts, plus the origin storage estimate. */
export interface DatabaseAccount {
  entities: number;
  statements: number;
  nodes: number;
  edges: number;
  snapshotNodes: number;
  snapshotEdges: number;
  sessions: number;
  errors: number;
  bytes: number;
  quota: number;
}
const DB_NAME = "openid-federation-browser";
const DB_VERSION = 4;
const ENTITIES = "entities";
const STATEMENTS = "statements";
const SESSIONS = "sessions";
const TOPOLOGY_NODES = "topology-nodes";
const TOPOLOGY_EDGES = "topology-edges";
const SNAPSHOT_NODES = "snapshot-nodes";
const SNAPSHOT_EDGES = "snapshot-edges";
const PENDING_IMPORT_KEY = "pending-import";
const ERRORS = "errors";
const TOPOLOGY_CHUNK = 1000;

type StoredError = LoggedError & { seq: number; ord?: number };

const toLoggedError = (entry: StoredError): LoggedError => ({
  id: entry.id,
  at: entry.at,
  source: entry.source,
  entity: entry.entity,
  message: entry.message,
  detail: entry.detail,
});

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const sizeOf = (value: unknown): number => {
  try {
    return JSON.stringify(value).length;
  } catch {
    return 2048;
  }
};

const PERSIST_CHUNK = 20;

const writeSlice = (db: IDBDatabase, nodes: GraphNode[], edges: GraphEdge[]) =>
  new Promise<void>((resolve, reject) => {
    const tx = db.transaction([ENTITIES, STATEMENTS], "readwrite");
    const entities = tx.objectStore(ENTITIES);
    const statements = tx.objectStore(STATEMENTS);
    for (const node of nodes) {
      if (!node.info?.ec) continue;
      entities.put(clone(node.info), cleanEntityID(node.id));
    }
    for (const edge of edges) {
      if (!edge.subStatement) continue;
      statements.put(clone(edge.subStatement), edge.id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

export class EntityStore {
  private entities = new Map<string, NodeInfo>();
  private statements = new Map<string, SubordianteStatement>();
  private entityBytes = new Map<string, number>();
  private statementBytes = new Map<string, number>();
  private pinned = new Set<string>();
  private retainedBytes = 0;
  private database: Promise<IDBDatabase | null> | undefined;
  private errorChain: Promise<unknown> = Promise.resolve();
  /** Holds the log only when IndexedDB cannot be opened. */
  private errorFallback: StoredError[] = [];
  private errorSeq = 0;
  private errorOrd = 0;

  pin(id: string) {
    this.pinned.add(cleanEntityID(id));
  }

  /** Keep only this resource open. Anything previously pinned is released. */
  hold(id: string) {
    const key = cleanEntityID(id);
    for (const pinned of [...this.pinned]) {
      if (pinned !== key) this.release(pinned);
    }
    this.pinned.add(key);
  }

  release(id: string) {
    const key = cleanEntityID(id);
    this.pinned.delete(key);
    this.pinned.delete(id);
    this.forgetEntity(key);
    this.forgetStatement(id);
    this.forgetStatement(key);
    for (const [statementId, statement] of [...this.statements]) {
      if (statementId === id || this.statementTouches(key, statement))
        this.forgetStatement(statementId);
    }
  }

  releaseUnpinned() {
    for (const key of [...this.entities.keys()]) {
      if (!this.pinned.has(key)) this.forgetEntity(key);
    }
    for (const key of [...this.statements.keys()]) {
      if (!this.pinned.has(key)) this.forgetStatement(key);
    }
  }

  releaseAll() {
    for (const id of [...this.pinned]) this.release(id);
    this.releaseUnpinned();
  }

  account(): MemoryAccount {
    return {
      payloads: this.entities.size + this.statements.size,
      bytes: this.retainedBytes,
      open: this.pinned.size,
    };
  }

  /** Counts stored records. Payloads stay on disk; only the storage estimate is read. */
  async statistics(): Promise<DatabaseAccount | null> {
    const db = await this.open();
    if (!db) return null;
    const [
      entities,
      statements,
      nodes,
      edges,
      snapshotNodes,
      snapshotEdges,
      sessions,
      errors,
    ] = await Promise.all([
      this.count(db, ENTITIES),
      this.count(db, STATEMENTS),
      this.count(db, TOPOLOGY_NODES),
      this.count(db, TOPOLOGY_EDGES),
      this.count(db, SNAPSHOT_NODES),
      this.count(db, SNAPSHOT_EDGES),
      this.count(db, SESSIONS),
      this.count(db, ERRORS),
    ]);
    const estimate = await readStorageEstimate();
    return {
      entities,
      statements,
      nodes,
      edges,
      snapshotNodes,
      snapshotEdges,
      sessions,
      errors,
      bytes: estimate.bytes,
      quota: estimate.quota,
    };
  }

  private statementTouches(key: string, statement: SubordianteStatement) {
    const iss = statement.payload?.iss;
    const sub = statement.payload?.sub;
    return (
      (typeof iss === "string" && cleanEntityID(iss) === key) ||
      (typeof sub === "string" && cleanEntityID(sub) === key)
    );
  }

  private rememberBytes(bytes: Map<string, number>, key: string, next: number) {
    const previous = bytes.get(key) ?? 0;
    bytes.set(key, next);
    this.retainedBytes += next - previous;
  }

  private forgetEntity(key: string) {
    if (!this.entities.has(key) && !this.entityBytes.has(key)) return;
    this.entities.delete(key);
    this.retainedBytes -= this.entityBytes.get(key) ?? 0;
    this.entityBytes.delete(key);
    if (this.retainedBytes < 0) this.retainedBytes = 0;
  }

  private forgetStatement(key: string) {
    if (!this.statements.has(key) && !this.statementBytes.has(key)) return;
    this.statements.delete(key);
    this.retainedBytes -= this.statementBytes.get(key) ?? 0;
    this.statementBytes.delete(key);
    if (this.retainedBytes < 0) this.retainedBytes = 0;
  }

  private rememberEntity(id: string, info: NodeInfo) {
    const key = cleanEntityID(id);
    this.forgetEntity(key);
    this.entities.set(key, info);
    this.rememberBytes(this.entityBytes, key, sizeOf(info));
    while (this.entities.size > ENTITY_CACHE_LIMIT) {
      const oldest = [...this.entities.keys()].find(
        (item) => !this.pinned.has(item),
      );
      if (!oldest) break;
      this.forgetEntity(oldest);
    }
  }

  private rememberStatement(id: string, statement: SubordianteStatement) {
    this.forgetStatement(id);
    this.statements.set(id, statement);
    this.rememberBytes(this.statementBytes, id, sizeOf(statement));
    while (this.statements.size > ENTITY_CACHE_LIMIT) {
      const oldest = [...this.statements.keys()].find(
        (item) => !this.pinned.has(item),
      );
      if (!oldest) break;
      this.forgetStatement(oldest);
    }
  }

  async putGraph(graph: Graph): Promise<void> {
    for (const node of graph.nodes) {
      if (!node.info?.ec) continue;
      this.rememberEntity(node.id, node.info);
    }
    for (const edge of graph.edges) {
      if (edge.subStatement) this.rememberStatement(edge.id, edge.subStatement);
    }
    const db = await this.open();
    if (!db) return;
    const payloads = graph.nodes.filter((node) => node.info?.ec);
    const statements = graph.edges.filter((edge) => edge.subStatement);
    const count = Math.max(payloads.length, statements.length);
    for (let offset = 0; offset < count; offset += PERSIST_CHUNK) {
      await writeSlice(
        db,
        payloads.slice(offset, offset + PERSIST_CHUNK),
        statements.slice(offset, offset + PERSIST_CHUNK),
      );
      this.releaseUnpinned();
    }
  }

  async get(id: string): Promise<NodeInfo | undefined> {
    const key = cleanEntityID(id);
    const cached = this.entities.get(key);
    if (cached) {
      this.rememberEntity(id, cached);
      return cached;
    }
    const db = await this.open();
    if (!db) return undefined;
    const stored = await this.request<NodeInfo | undefined>(
      db.transaction(ENTITIES, "readonly").objectStore(ENTITIES).get(key),
    );
    if (!stored) return undefined;
    this.rememberEntity(id, stored);
    return stored;
  }

  async getStatement(id: string): Promise<SubordianteStatement | undefined> {
    const cached = this.statements.get(id);
    if (cached) return cached;
    const db = await this.open();
    if (!db) return undefined;
    const stored = await this.request<SubordianteStatement | undefined>(
      db.transaction(STATEMENTS, "readonly").objectStore(STATEMENTS).get(id),
    );
    if (stored) this.rememberStatement(id, stored);
    return stored;
  }

  async putSession(name: string, index: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await this.request(
      db
        .transaction(SESSIONS, "readwrite")
        .objectStore(SESSIONS)
        .put(index, name),
    );
  }

  async getSession(name: string): Promise<string | undefined> {
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(SESSIONS)) return undefined;
    return this.request<string | undefined>(
      db.transaction(SESSIONS, "readonly").objectStore(SESSIONS).get(name),
    );
  }

  async putPendingImport(dump: Blob): Promise<void> {
    const db = await this.open();
    if (!db) throw new Error("Storage unavailable");
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        reject(error ?? new Error("Failed to store the import"));
      };
      const tx = db.transaction(SESSIONS, "readwrite");
      tx.objectStore(SESSIONS).put(dump, PENDING_IMPORT_KEY);
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      tx.onerror = () => fail(tx.error);
      tx.onabort = () => fail(tx.error);
    });
  }

  async readPendingImport(): Promise<string | undefined> {
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(SESSIONS)) return undefined;
    const stored = await this.request<unknown>(
      db
        .transaction(SESSIONS, "readonly")
        .objectStore(SESSIONS)
        .get(PENDING_IMPORT_KEY),
    );
    if (typeof stored === "string") return stored;
    if (typeof Blob !== "undefined" && stored instanceof Blob)
      return stored.text();
    return undefined;
  }

  async clearPendingImport(): Promise<void> {
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(SESSIONS)) return;
    await this.request(
      db
        .transaction(SESSIONS, "readwrite")
        .objectStore(SESSIONS)
        .delete(PENDING_IMPORT_KEY),
    );
  }

  async deleteSession(name: string): Promise<void> {
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(SESSIONS)) return;
    await this.request(
      db.transaction(SESSIONS, "readwrite").objectStore(SESSIONS).delete(name),
    );
    await this.deleteSnapshot(name);
  }

  async putTopology(
    nodes: SessionIndexNode[],
    edges: SessionIndexEdge[],
  ): Promise<void> {
    const db = await this.open();
    if (!db || (nodes.length === 0 && edges.length === 0)) return;
    const steps = Math.max(
      Math.ceil(nodes.length / TOPOLOGY_CHUNK),
      Math.ceil(edges.length / TOPOLOGY_CHUNK),
      1,
    );
    for (let step = 0; step < steps; step += 1) {
      const nodeSlice = nodes.slice(
        step * TOPOLOGY_CHUNK,
        (step + 1) * TOPOLOGY_CHUNK,
      );
      const edgeSlice = edges.slice(
        step * TOPOLOGY_CHUNK,
        (step + 1) * TOPOLOGY_CHUNK,
      );
      if (nodeSlice.length === 0 && edgeSlice.length === 0) continue;
      await this.transact([TOPOLOGY_NODES, TOPOLOGY_EDGES], (tx) => {
        const nodeStore = tx.objectStore(TOPOLOGY_NODES);
        const edgeStore = tx.objectStore(TOPOLOGY_EDGES);
        for (const node of nodeSlice)
          nodeStore.put(node, cleanEntityID(node.id));
        for (const edge of edgeSlice) edgeStore.put(edge, edge.id);
      });
    }
  }

  async deleteTopology(nodeIds: string[], edgeIds: string[]): Promise<void> {
    const db = await this.open();
    if (!db || (nodeIds.length === 0 && edgeIds.length === 0)) return;
    await this.transact([TOPOLOGY_NODES, TOPOLOGY_EDGES], (tx) => {
      const nodeStore = tx.objectStore(TOPOLOGY_NODES);
      const edgeStore = tx.objectStore(TOPOLOGY_EDGES);
      for (const id of nodeIds) nodeStore.delete(cleanEntityID(id));
      for (const id of edgeIds) edgeStore.delete(id);
    });
  }

  async clearTopology(): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await this.transact([TOPOLOGY_NODES, TOPOLOGY_EDGES], (tx) => {
      tx.objectStore(TOPOLOGY_NODES).clear();
      tx.objectStore(TOPOLOGY_EDGES).clear();
    });
  }

  async loadTopology(): Promise<Graph> {
    const db = await this.open();
    if (!db) return { nodes: [], edges: [] };
    const nodes = await this.getAll<SessionIndexNode>(db, TOPOLOGY_NODES);
    const edges = await this.getAll<SessionIndexEdge>(db, TOPOLOGY_EDGES);
    return {
      nodes: nodes.map(
        (node) =>
          ({
            id: node.id,
            label: node.label,
            fill: node.fill,
            entityType: node.entityType,
            icon: node.icon,
          }) as GraphNode,
      ),
      edges: edges.map(
        (edge) =>
          ({
            id: edge.id,
            source: edge.source,
            target: edge.target,
            label: edge.label,
            fill: edge.fill,
          }) as GraphEdge,
      ),
    };
  }

  async snapshotTopology(name: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    const nodes = await this.getAll<SessionIndexNode>(db, TOPOLOGY_NODES);
    const edges = await this.getAll<SessionIndexEdge>(db, TOPOLOGY_EDGES);
    await this.deleteSnapshot(name);
    const steps = Math.max(
      Math.ceil(nodes.length / TOPOLOGY_CHUNK),
      Math.ceil(edges.length / TOPOLOGY_CHUNK),
      1,
    );
    for (let step = 0; step < steps; step += 1) {
      const nodeSlice = nodes.slice(
        step * TOPOLOGY_CHUNK,
        (step + 1) * TOPOLOGY_CHUNK,
      );
      const edgeSlice = edges.slice(
        step * TOPOLOGY_CHUNK,
        (step + 1) * TOPOLOGY_CHUNK,
      );
      if (nodeSlice.length === 0 && edgeSlice.length === 0) continue;
      await this.transact([SNAPSHOT_NODES, SNAPSHOT_EDGES], (tx) => {
        const nodeStore = tx.objectStore(SNAPSHOT_NODES);
        const edgeStore = tx.objectStore(SNAPSHOT_EDGES);
        for (const node of nodeSlice)
          nodeStore.put(node, [name, cleanEntityID(node.id)]);
        for (const edge of edgeSlice) edgeStore.put(edge, [name, edge.id]);
      });
    }
  }

  async restoreTopology(name: string): Promise<void> {
    const db = await this.open();
    if (!db) return;
    const range = snapshotRange(name);
    const nodes = await this.getAll<SessionIndexNode>(
      db,
      SNAPSHOT_NODES,
      range,
    );
    const edges = await this.getAll<SessionIndexEdge>(
      db,
      SNAPSHOT_EDGES,
      range,
    );
    await this.clearTopology();
    await this.putTopology(nodes, edges);
  }

  async hydrate(graph: Graph, only?: string[]): Promise<Graph> {
    if (only && only.length === 0) return graph;
    const limit = only?.map((id) => cleanEntityID(id));
    const wanted = limit ? new Set(limit) : undefined;
    const nodes: GraphNode[] = await Promise.all(
      graph.nodes.map(async (node) => {
        if (wanted && !wanted.has(cleanEntityID(node.id))) return node;
        if (node.info?.ec) return node;
        const info = await this.get(node.id);
        return info ? { ...node, info } : node;
      }),
    );
    const byId = new Map(nodes.map((node) => [cleanEntityID(node.id), node]));
    const edges: GraphEdge[] = await Promise.all(
      graph.edges.map(async (edge) => {
        if (edge.subStatement) return edge;
        const sourceWanted = !wanted || wanted.has(cleanEntityID(edge.source));
        const targetWanted = !wanted || wanted.has(cleanEntityID(edge.target));
        if (!sourceWanted || !targetWanted) return edge;
        const statement = await this.getStatement(edge.id);
        if (statement) return { ...edge, subStatement: statement };
        const child = byId.get(cleanEntityID(edge.target));
        const parent = byId.get(cleanEntityID(edge.source));
        const fromChild = parent?.info
          ? child?.info?.ec?.subordinates?.[parent.info.ec.entity]
          : undefined;
        return fromChild ? { ...edge, subStatement: fromChild } : edge;
      }),
    );
    return { nodes, edges };
  }

  private async deleteSnapshot(name: string): Promise<void> {
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(SNAPSHOT_NODES)) return;
    const range = snapshotRange(name);
    await this.transact([SNAPSHOT_NODES, SNAPSHOT_EDGES], (tx) => {
      tx.objectStore(SNAPSHOT_NODES).delete(range);
      tx.objectStore(SNAPSHOT_EDGES).delete(range);
    });
  }

  /** Append error-console records and drop later ones past the cap (FILO). */
  appendErrors(
    entries: LoggedError[],
    limit = MAX_LOGGED_ERRORS,
  ): Promise<number> {
    return this.enqueue(() => this.writeErrors(entries, limit));
  }

  /** Drop later records until the queue fits the cap (FILO). */
  trimErrors(limit: number): Promise<number> {
    return this.enqueue(() => this.writeErrors([], limit));
  }

  readErrors(): Promise<LoggedError[]> {
    return this.enqueue(() => this.readErrorsNow());
  }

  countErrors(): Promise<number> {
    return this.enqueue(() => this.countErrorsNow());
  }

  clearErrors(): Promise<void> {
    return this.enqueue(() => this.clearErrorsNow());
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.errorChain.then(work, work);
    this.errorChain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async writeErrors(
    entries: LoggedError[],
    limit = MAX_LOGGED_ERRORS,
  ): Promise<number> {
    const cap = clampMessageQueueSize(limit);
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(ERRORS)) {
      return this.writeErrorsFallback(entries, cap);
    }
    await this.writeErrorsDb(db, entries, cap);
    return this.count(db, ERRORS);
  }

  private writeErrorsFallback(entries: LoggedError[], cap: number): number {
    this.errorOrd = this.errorFallback.reduce(
      (max, entry) => Math.max(max, entry.ord ?? 0),
      this.errorOrd,
    );
    let stored: StoredError[] = [];
    if (entries.length > 0) {
      const start = this.errorSeq + entries.length;
      stored = entries.map((entry, index) => {
        this.errorOrd += 1;
        return { ...entry, seq: start - index, ord: this.errorOrd };
      });
      this.errorSeq = start;
    }
    this.errorFallback = retainFilo(
      [...stored, ...this.errorFallback].map((entry) => ({
        ...entry,
        ord: entry.ord ?? 0,
      })),
      cap,
    );
    return this.errorFallback.length;
  }

  private writeErrorsDb(
    db: IDBDatabase,
    entries: LoggedError[],
    cap: number,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const tx = db.transaction(ERRORS, "readwrite");
      const store = tx.objectStore(ERRORS);
      const finish = (error?: unknown) => {
        if (settled) return;
        settled = true;
        if (error) reject(error instanceof Error ? error : tx.error);
        else resolve();
      };
      const all = store.getAll();
      all.onerror = () => finish(all.error);
      all.onsuccess = () => {
        const existing = (all.result as StoredError[]).map((entry) => ({
          ...entry,
          ord: typeof entry.ord === "number" ? entry.ord : 0,
        }));
        const maxSeq = existing.reduce(
          (max, entry) => Math.max(max, entry.seq),
          0,
        );
        const maxOrd = existing.reduce(
          (max, entry) => Math.max(max, entry.ord),
          0,
        );
        const start = maxSeq + entries.length;
        const stored = entries.map((entry, index) => ({
          ...entry,
          seq: start - index,
          ord: maxOrd + index + 1,
        }));
        this.errorSeq = start;
        this.errorOrd = maxOrd + entries.length;
        const kept = new Set(
          retainFilo([...stored, ...existing], cap).map((entry) => entry.id),
        );
        stored.forEach((entry) => {
          if (kept.has(entry.id)) store.put(entry);
        });
        existing.forEach((entry) => {
          if (!kept.has(entry.id)) store.delete(entry.id);
        });
      };
      tx.oncomplete = () => finish();
      tx.onerror = () => finish(tx.error);
      tx.onabort = () => finish(tx.error);
    });
  }

  private async readErrorsNow(): Promise<LoggedError[]> {
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(ERRORS))
      return this.errorFallback.map(toLoggedError);
    const stored = await this.getAll<StoredError>(db, ERRORS);
    stored.sort((left, right) => right.seq - left.seq);
    return stored.map(toLoggedError);
  }

  private async countErrorsNow(): Promise<number> {
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(ERRORS))
      return this.errorFallback.length;
    return this.count(db, ERRORS);
  }

  private async clearErrorsNow(): Promise<void> {
    this.errorFallback = [];
    this.errorSeq = 0;
    this.errorOrd = 0;
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(ERRORS)) return;
    await this.transact([ERRORS], (tx) => {
      tx.objectStore(ERRORS).clear();
    });
  }

  private open(): Promise<IDBDatabase | null> {
    if (this.database) return this.database;
    this.database = new Promise((resolve) => {
      if (typeof indexedDB === "undefined") {
        resolve(null);
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(ENTITIES))
          db.createObjectStore(ENTITIES);
        if (!db.objectStoreNames.contains(STATEMENTS))
          db.createObjectStore(STATEMENTS);
        if (!db.objectStoreNames.contains(SESSIONS))
          db.createObjectStore(SESSIONS);
        if (!db.objectStoreNames.contains(TOPOLOGY_NODES))
          db.createObjectStore(TOPOLOGY_NODES);
        if (!db.objectStoreNames.contains(TOPOLOGY_EDGES))
          db.createObjectStore(TOPOLOGY_EDGES);
        if (!db.objectStoreNames.contains(SNAPSHOT_NODES))
          db.createObjectStore(SNAPSHOT_NODES);
        if (!db.objectStoreNames.contains(SNAPSHOT_EDGES))
          db.createObjectStore(SNAPSHOT_EDGES);
        if (!db.objectStoreNames.contains(ERRORS)) {
          const errors = db.createObjectStore(ERRORS, { keyPath: "id" });
          errors.createIndex("seq", "seq");
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    });
    return this.database;
  }

  private request<T>(req: IDBRequest<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  private transact(
    names: string[],
    write: (tx: IDBTransaction) => void,
  ): Promise<void> {
    return this.open().then((db) => {
      if (!db) return;
      return new Promise<void>((resolve, reject) => {
        const tx = db.transaction(names, "readwrite");
        write(tx);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    });
  }

  private count(db: IDBDatabase, name: string): Promise<number> {
    if (!db.objectStoreNames.contains(name)) return Promise.resolve(0);
    return this.request(
      db.transaction(name, "readonly").objectStore(name).count(),
    );
  }

  private getAll<T>(
    db: IDBDatabase,
    name: string,
    range?: IDBKeyRange,
  ): Promise<T[]> {
    return this.request(
      db.transaction(name, "readonly").objectStore(name).getAll(range),
    );
  }
}

const snapshotRange = (name: string) =>
  IDBKeyRange.bound([name, ""], [name, "\uffff"]);

const readStorageEstimate = async (): Promise<{
  bytes: number;
  quota: number;
}> => {
  const estimate = globalThis.navigator?.storage?.estimate;
  if (!estimate) return { bytes: 0, quota: 0 };
  try {
    const result = await estimate.call(globalThis.navigator.storage);
    const bytes = result.usage ?? 0;
    const quota = result.quota ?? 0;
    return {
      bytes: Number.isFinite(bytes) && bytes > 0 ? bytes : 0,
      quota: Number.isFinite(quota) && quota > 0 ? quota : 0,
    };
  } catch {
    return { bytes: 0, quota: 0 };
  }
};

export const entityStore = new EntityStore();
