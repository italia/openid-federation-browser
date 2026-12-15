import { Graph, GraphEdge, GraphNode } from "./graph-data/types";
import { DISCOVERY_CONCURRENCY } from "./openid-federation/requestPool";
import { NodeInfo, SubordianteStatement } from "./openid-federation/types";
import { cleanEntityID, sameEntity } from "./utils";

/** Primary cache holds in-flight fetches. Pinned (open) resources are not evicted. */
export const ENTITY_CACHE_LIMIT = DISCOVERY_CONCURRENCY;

export interface MemoryAccount {
  payloads: number;
  bytes: number;
  open: number;
}
const DB_NAME = "openid-federation-browser";
const DB_VERSION = 2;
const ENTITIES = "entities";
const STATEMENTS = "statements";
const SESSIONS = "sessions";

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

  async deleteSession(name: string): Promise<void> {
    const db = await this.open();
    if (!db || !db.objectStoreNames.contains(SESSIONS)) return;
    await this.request(
      db.transaction(SESSIONS, "readwrite").objectStore(SESSIONS).delete(name),
    );
  }

  async hydrate(graph: Graph, only?: string[]): Promise<Graph> {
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
    const edges: GraphEdge[] = await Promise.all(
      graph.edges.map(async (edge) => {
        if (edge.subStatement) return edge;
        const sourceWanted = !wanted || wanted.has(cleanEntityID(edge.source));
        const targetWanted = !wanted || wanted.has(cleanEntityID(edge.target));
        if (!sourceWanted || !targetWanted) return edge;
        const statement = await this.getStatement(edge.id);
        if (statement) return { ...edge, subStatement: statement };
        const child = nodes.find((node) => sameEntity(node.id, edge.target));
        const parent = nodes.find((node) => sameEntity(node.id, edge.source));
        const fromChild = parent?.info
          ? child?.info?.ec?.subordinates?.[parent.info.ec.entity]
          : undefined;
        return fromChild ? { ...edge, subStatement: fromChild } : edge;
      }),
    );
    return { nodes, edges };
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
}

export const entityStore = new EntityStore();
