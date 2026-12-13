export interface Timestamp {
  wall: number;
  counter: number;
  node: string;
}

export interface Operation {
  id: string;
  collection: string;
  docId: string;
  type: "set" | "delete";
  fields?: Record<string, unknown>;
  ts: Timestamp;
}

export interface StorageAdapter {
  load(): Promise<{ ops: Operation[]; meta: Record<string, unknown> } | null>;
  save(state: { ops: Operation[]; meta: Record<string, unknown> }): Promise<void>;
  clear(): Promise<void>;
}

export interface Transport {
  push(ops: Operation[]): Promise<void>;
  pull(since: number): Promise<{ ops: Operation[]; cursor: number }>;
}

export interface ChangeEvent<T extends Record<string, unknown> = Record<string, unknown>> {
  collection: string;
  docId: string;
  type: "set" | "delete";
  origin: "local" | "remote";
  doc: (T & { id: string }) | null;
}

export interface Collection<T extends Record<string, unknown> = Record<string, unknown>> {
  readonly name: string;
  insert(doc: T & { id?: string }): Promise<string>;
  update(id: string, fields: Partial<T>): Promise<void>;
  remove(id: string): Promise<void>;
  get(id: string): (T & { id: string }) | null;
  all(): Array<T & { id: string }>;
  subscribe(listener: (event: ChangeEvent<T>) => void): () => void;
}

export interface ZeroCloudOptions {
  nodeId?: string;
  storage?: StorageAdapter;
  transport?: Transport;
}

export class ZeroCloud {
  constructor(options?: ZeroCloudOptions);
  ready(): Promise<void>;
  readonly nodeId: string;
  readonly pendingCount: number;
  collection<T extends Record<string, unknown> = Record<string, unknown>>(
    name: string,
  ): Collection<T>;
  subscribe(listener: (event: ChangeEvent) => void): () => void;
  operations(): Operation[];
  sync(): Promise<{ pushed: number; pulled: number }>;
  syncWithRetry(options?: { retries?: number; baseDelayMs?: number }): Promise<{
    pushed: number;
    pulled: number;
  }>;
  clear(): Promise<void>;
}

export class HybridLogicalClock {
  constructor(nodeId: string);
  readonly nodeId: string;
  now(): Timestamp;
  receive(remote: Timestamp): Timestamp;
}

export function compareTimestamps(a: Timestamp, b: Timestamp): number;
export function serializeTimestamp(ts: Timestamp): string;
export function parseTimestamp(text: string): Timestamp;

export class MemoryStorage implements StorageAdapter {
  load(): Promise<{ ops: Operation[]; meta: Record<string, unknown> } | null>;
  save(state: { ops: Operation[]; meta: Record<string, unknown> }): Promise<void>;
  clear(): Promise<void>;
}

export class LocalStorageAdapter implements StorageAdapter {
  constructor(key?: string);
  load(): Promise<{ ops: Operation[]; meta: Record<string, unknown> } | null>;
  save(state: { ops: Operation[]; meta: Record<string, unknown> }): Promise<void>;
  clear(): Promise<void>;
}

export class FileStorage implements StorageAdapter {
  constructor(path: string);
  load(): Promise<{ ops: Operation[]; meta: Record<string, unknown> } | null>;
  save(state: { ops: Operation[]; meta: Record<string, unknown> }): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryHub {
  transport(): Transport;
}

export class HttpTransport implements Transport {
  constructor(
    baseUrl: string,
    options?: { namespace?: string; token?: string; fetchImpl?: typeof fetch },
  );
  push(ops: Operation[]): Promise<void>;
  pull(since?: number): Promise<{ ops: Operation[]; cursor: number }>;
}
