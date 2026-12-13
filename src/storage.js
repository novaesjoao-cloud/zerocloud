/**
 * Storage adapters.
 *
 * ZeroCloud persists two things: the operation log (source of truth for
 * sync) and a small metadata record (nodeId, sync cursor). Any object
 * implementing this async interface can be plugged in:
 *
 *   load():  Promise<{ ops: Operation[], meta: object } | null>
 *   save(state): Promise<void>
 *   clear(): Promise<void>
 *
 * Built-in adapters: MemoryStorage (tests/SSR), LocalStorageAdapter
 * (browsers), FileStorage (Node.js, JSON file with atomic replace).
 */

export class MemoryStorage {
  #state = null;

  async load() {
    return this.#state ? structuredClone(this.#state) : null;
  }

  async save(state) {
    this.#state = structuredClone(state);
  }

  async clear() {
    this.#state = null;
  }
}

export class LocalStorageAdapter {
  #key;

  constructor(key = "zerocloud") {
    this.#key = key;
  }

  async load() {
    const raw = globalThis.localStorage?.getItem(this.#key);
    return raw ? JSON.parse(raw) : null;
  }

  async save(state) {
    globalThis.localStorage?.setItem(this.#key, JSON.stringify(state));
  }

  async clear() {
    globalThis.localStorage?.removeItem(this.#key);
  }
}

export class FileStorage {
  #path;

  constructor(path) {
    if (!path) throw new TypeError("FileStorage requires a file path");
    this.#path = path;
  }

  async #fs() {
    // Dynamic import keeps this module browser-safe.
    return import("node:fs/promises");
  }

  async load() {
    const fs = await this.#fs();
    try {
      return JSON.parse(await fs.readFile(this.#path, "utf8"));
    } catch (err) {
      if (err.code === "ENOENT") return null;
      throw err;
    }
  }

  async save(state) {
    const fs = await this.#fs();
    const tmp = `${this.#path}.tmp-${process.pid}`;
    await fs.writeFile(tmp, JSON.stringify(state), "utf8");
    await fs.rename(tmp, this.#path); // atomic on POSIX
  }

  async clear() {
    const fs = await this.#fs();
    await fs.rm(this.#path, { force: true });
  }
}
