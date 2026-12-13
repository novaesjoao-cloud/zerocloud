import { HybridLogicalClock, compareTimestamps } from "./clock.js";
import { MemoryStorage } from "./storage.js";

/**
 * ZeroCloud core: a local-first document store.
 *
 * Model
 * -----
 * Every mutation is recorded as an immutable *operation*:
 *
 *   { id, collection, docId, type: "set" | "delete", fields?, ts }
 *
 * - `set` carries field-level values. Merging is last-writer-wins *per
 *   field* using Hybrid Logical Clock timestamps, so two devices editing
 *   different fields of the same document offline both keep their edits.
 * - `delete` writes a tombstone. A later `set` (higher timestamp)
 *   resurrects the document; an earlier one does not.
 * - Applying the same operation twice is a no-op (idempotent), and
 *   operations can arrive in any order — replicas always converge.
 *
 * The store works fully offline. `sync()` exchanges operations with a
 * transport (see transport.js) whenever connectivity is available.
 */

let fallbackCounter = 0;

function randomId(prefix) {
  const uuid =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${(fallbackCounter += 1).toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  return prefix ? `${prefix}_${uuid}` : uuid;
}

export class ZeroCloud {
  #clock;
  #storage;
  #transport;
  #nodeId;
  /** @type {Map<string, Map<string, {fields: Map<string,{value:any,ts:object}>, tombstone: object|null}>>} */
  #collections = new Map();
  #ops = [];
  #seen = new Set();
  #pending = new Set(); // local op ids not yet pushed
  #cursor = 0; // server sequence cursor for pull
  #listeners = new Set();
  #ready;

  /**
   * @param {object} [options]
   * @param {string} [options.nodeId] Stable id for this device. Generated and persisted if omitted.
   * @param {object} [options.storage] Storage adapter (default: MemoryStorage).
   * @param {object} [options.transport] Sync transport with push/pull (see transport.js).
   */
  constructor({ nodeId, storage, transport } = {}) {
    this.#storage = storage ?? new MemoryStorage();
    this.#transport = transport ?? null;
    this.#nodeId = nodeId ?? null;
    this.#ready = this.#init();
  }

  async #init() {
    const saved = await this.#storage.load();
    if (saved) {
      this.#nodeId = this.#nodeId ?? saved.meta?.nodeId ?? randomId("node");
      this.#cursor = saved.meta?.cursor ?? 0;
      for (const op of saved.ops ?? []) this.#apply(op, { remote: true });
      for (const id of saved.meta?.pending ?? []) {
        if (this.#seen.has(id)) this.#pending.add(id);
      }
    } else {
      this.#nodeId = this.#nodeId ?? randomId("node");
    }
    this.#clock = new HybridLogicalClock(this.#nodeId);
    // Make sure future local timestamps are causally after everything loaded.
    for (const op of this.#ops) this.#clock.receive(op.ts);
  }

  /** Resolves when persisted state has been loaded. */
  ready() {
    return this.#ready;
  }

  get nodeId() {
    return this.#nodeId;
  }

  /** Number of local operations waiting to be pushed. */
  get pendingCount() {
    return this.#pending.size;
  }

  /**
   * Get a collection handle. Collections are created implicitly.
   *
   *   const todos = db.collection("todos");
   *   const id = await todos.insert({ title: "Ship it", done: false });
   *   await todos.update(id, { done: true });
   *   todos.all(); // [{ id, title: "Ship it", done: true }]
   */
  collection(name) {
    if (!name || typeof name !== "string") {
      throw new TypeError("collection(name) requires a name");
    }
    const db = this;
    return {
      name,
      async insert(doc) {
        await db.#ready;
        const id = doc?.id ?? randomId();
        const { id: _ignored, ...fields } = doc ?? {};
        await db.#mutate({ collection: name, docId: id, type: "set", fields });
        return id;
      },
      async update(id, fields) {
        await db.#ready;
        await db.#mutate({ collection: name, docId: id, type: "set", fields });
      },
      async remove(id) {
        await db.#ready;
        await db.#mutate({ collection: name, docId: id, type: "delete" });
      },
      get(id) {
        return db.#materialize(name, id);
      },
      all() {
        const docs = [];
        for (const id of db.#collections.get(name)?.keys() ?? []) {
          const doc = db.#materialize(name, id);
          if (doc) docs.push(doc);
        }
        return docs;
      },
      /** Subscribe to changes in this collection. Returns an unsubscribe function. */
      subscribe(listener) {
        return db.#subscribe((event) => {
          if (event.collection === name) listener(event);
        });
      },
    };
  }

  /** Subscribe to every change. Returns an unsubscribe function. */
  subscribe(listener) {
    return this.#subscribe(listener);
  }

  #subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(event) {
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {
        // Listener errors must never break replication.
      }
    }
  }

  async #mutate({ collection, docId, type, fields }) {
    const op = {
      id: randomId("op"),
      collection,
      docId,
      type,
      ...(type === "set" ? { fields: structuredClone(fields ?? {}) } : {}),
      ts: this.#clock.now(),
    };
    this.#apply(op, { remote: false });
    this.#pending.add(op.id);
    await this.#persist();
    return op;
  }

  /**
   * Apply an operation to local state. Returns true if it changed
   * anything. Safe to call with duplicates and out-of-order ops.
   */
  #apply(op, { remote }) {
    if (this.#seen.has(op.id)) return false;
    this.#seen.add(op.id);
    this.#ops.push(op);
    if (remote && this.#clock) this.#clock.receive(op.ts);

    let col = this.#collections.get(op.collection);
    if (!col) {
      col = new Map();
      this.#collections.set(op.collection, col);
    }
    let doc = col.get(op.docId);
    if (!doc) {
      doc = { fields: new Map(), tombstone: null };
      col.set(op.docId, doc);
    }

    let changed = false;
    if (op.type === "delete") {
      if (!doc.tombstone || compareTimestamps(op.ts, doc.tombstone) > 0) {
        doc.tombstone = op.ts;
        changed = true;
      }
    } else if (op.type === "set") {
      for (const [field, value] of Object.entries(op.fields ?? {})) {
        const current = doc.fields.get(field);
        if (!current || compareTimestamps(op.ts, current.ts) > 0) {
          doc.fields.set(field, { value: structuredClone(value), ts: op.ts });
          changed = true;
        }
      }
    }

    if (changed) {
      this.#emit({
        collection: op.collection,
        docId: op.docId,
        type: op.type,
        origin: remote ? "remote" : "local",
        doc: this.#materialize(op.collection, op.docId),
      });
    }
    return changed;
  }

  #materialize(collection, docId) {
    const doc = this.#collections.get(collection)?.get(docId);
    if (!doc) return null;
    const out = { id: docId };
    let visible = false;
    for (const [field, { value, ts }] of doc.fields) {
      // A field survives a tombstone only if it was written after it.
      if (doc.tombstone && compareTimestamps(ts, doc.tombstone) <= 0) continue;
      out[field] = structuredClone(value);
      visible = true;
    }
    return visible ? out : null;
  }

  async #persist() {
    await this.#storage.save({
      ops: this.#ops,
      meta: {
        nodeId: this.#nodeId,
        cursor: this.#cursor,
        pending: [...this.#pending],
      },
    });
  }

  /** All operations in the local log (defensive copy). */
  operations() {
    return structuredClone(this.#ops);
  }

  /**
   * Exchange operations with the configured transport:
   * push pending local ops, then pull everything newer than our cursor.
   *
   * Safe to call while offline — it throws, and nothing is lost; call it
   * again when connectivity returns. Returns { pushed, pulled }.
   */
  async sync() {
    await this.#ready;
    if (!this.#transport) {
      throw new Error("ZeroCloud: no transport configured for sync()");
    }

    const toPush = this.#ops.filter((op) => this.#pending.has(op.id));
    let pushed = 0;
    if (toPush.length > 0) {
      await this.#transport.push(toPush);
      for (const op of toPush) this.#pending.delete(op.id);
      pushed = toPush.length;
    }

    const { ops, cursor } = await this.#transport.pull(this.#cursor);
    let pulled = 0;
    for (const op of ops) {
      const isNew = !this.#seen.has(op.id);
      this.#apply(op, { remote: true });
      if (isNew) pulled += 1;
    }
    if (typeof cursor === "number" && cursor > this.#cursor) {
      this.#cursor = cursor;
    }
    await this.#persist();
    return { pushed, pulled };
  }

  /**
   * Sync with exponential backoff + jitter. Resolves on first success,
   * rejects after `retries` attempts. Handy on reconnect events:
   *
   *   window.addEventListener("online", () => db.syncWithRetry());
   */
  async syncWithRetry({ retries = 5, baseDelayMs = 500 } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await this.sync();
      } catch (err) {
        lastError = err;
        if (attempt === retries) break;
        const delay = baseDelayMs * 2 ** attempt * (0.5 + Math.random());
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
    throw lastError;
  }

  /** Wipe local state and persisted storage. */
  async clear() {
    await this.#ready;
    this.#collections.clear();
    this.#ops = [];
    this.#seen.clear();
    this.#pending.clear();
    this.#cursor = 0;
    await this.#storage.clear();
  }
}
