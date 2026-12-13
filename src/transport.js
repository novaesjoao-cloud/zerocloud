/**
 * Sync transports.
 *
 * A transport is any object with:
 *
 *   push(ops):          Promise<void>            — send local operations
 *   pull(sinceCursor):  Promise<{ ops, cursor }> — fetch newer operations
 *
 * The server is deliberately dumb: it stores operations per namespace,
 * stamps each with a monotonic sequence number, and hands them back.
 * All conflict resolution happens on the client, deterministically.
 * That keeps the server trivial to self-host — or replace.
 */

/**
 * In-process hub. Perfect for tests, demos, and simulating multiple
 * devices in a single process.
 */
export class MemoryHub {
  #log = []; // [{ seq, op }]
  #seq = 0;
  #ids = new Set();

  /** Create a transport bound to this hub. */
  transport() {
    const hub = this;
    return {
      async push(ops) {
        for (const op of ops) {
          if (hub.#ids.has(op.id)) continue; // idempotent
          hub.#ids.add(op.id);
          hub.#seq += 1;
          hub.#log.push({ seq: hub.#seq, op: structuredClone(op) });
        }
      },
      async pull(since = 0) {
        const ops = hub.#log
          .filter((entry) => entry.seq > since)
          .map((entry) => structuredClone(entry.op));
        return { ops, cursor: hub.#seq };
      },
    };
  }
}

/**
 * HTTP transport talking to a ZeroCloud sync server (see server.js).
 *
 *   const transport = new HttpTransport("https://sync.example.com", {
 *     namespace: "user-123",   // isolates one user's / tenant's data
 *     token: sessionToken,     // sent as a Bearer token
 *   });
 */
export class HttpTransport {
  #baseUrl;
  #namespace;
  #token;
  #fetch;

  constructor(baseUrl, { namespace = "default", token, fetchImpl } = {}) {
    if (!baseUrl) throw new TypeError("HttpTransport requires a baseUrl");
    this.#baseUrl = baseUrl.replace(/\/$/, "");
    this.#namespace = namespace;
    this.#token = token;
    this.#fetch = fetchImpl ?? globalThis.fetch;
    if (!this.#fetch) throw new Error("HttpTransport: no fetch implementation available");
  }

  #headers() {
    return {
      "content-type": "application/json",
      "x-zerocloud-namespace": this.#namespace,
      ...(this.#token ? { authorization: `Bearer ${this.#token}` } : {}),
    };
  }

  async push(ops) {
    const res = await this.#fetch(`${this.#baseUrl}/sync/push`, {
      method: "POST",
      headers: this.#headers(),
      body: JSON.stringify({ ops }),
    });
    if (!res.ok) throw new Error(`ZeroCloud push failed: HTTP ${res.status}`);
  }

  async pull(since = 0) {
    const res = await this.#fetch(
      `${this.#baseUrl}/sync/pull?since=${encodeURIComponent(since)}`,
      { headers: this.#headers() },
    );
    if (!res.ok) throw new Error(`ZeroCloud pull failed: HTTP ${res.status}`);
    return res.json();
  }
}
