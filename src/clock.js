/**
 * Hybrid Logical Clock (HLC).
 *
 * Combines wall-clock time with a logical counter so timestamps are
 * monotonic on a single device and causally consistent across devices,
 * even when device clocks drift. Every operation in ZeroCloud carries an
 * HLC timestamp; conflict resolution is a deterministic comparison of
 * these timestamps, so all replicas converge to the same state without
 * coordination.
 *
 * A timestamp is serialized as `<wallMs>.<counter>@<nodeId>`, which is
 * lexicographically sortable when wallMs is zero-padded — we keep the
 * structured form internally and compare numerically.
 */

export class HybridLogicalClock {
  #wall = 0;
  #counter = 0;
  #nodeId;

  constructor(nodeId) {
    if (!nodeId || typeof nodeId !== "string") {
      throw new TypeError("HybridLogicalClock requires a nodeId string");
    }
    this.#nodeId = nodeId;
  }

  get nodeId() {
    return this.#nodeId;
  }

  /** Produce a new timestamp for a local event. */
  now() {
    const physical = Date.now();
    if (physical > this.#wall) {
      this.#wall = physical;
      this.#counter = 0;
    } else {
      this.#counter += 1;
    }
    return this.#stamp();
  }

  /**
   * Merge a remote timestamp into the local clock (called when a remote
   * operation arrives) and return a timestamp that is causally after it.
   */
  receive(remote) {
    const physical = Date.now();
    const maxWall = Math.max(physical, this.#wall, remote.wall);
    if (maxWall === this.#wall && maxWall === remote.wall) {
      this.#counter = Math.max(this.#counter, remote.counter) + 1;
    } else if (maxWall === this.#wall) {
      this.#counter += 1;
    } else if (maxWall === remote.wall) {
      this.#counter = remote.counter + 1;
    } else {
      this.#counter = 0;
    }
    this.#wall = maxWall;
    return this.#stamp();
  }

  #stamp() {
    return { wall: this.#wall, counter: this.#counter, node: this.#nodeId };
  }
}

/**
 * Total order over timestamps: wall time, then logical counter, then
 * nodeId as a deterministic tie-breaker. Returns a negative number if
 * a < b, positive if a > b, and 0 if they are identical.
 */
export function compareTimestamps(a, b) {
  if (a.wall !== b.wall) return a.wall < b.wall ? -1 : 1;
  if (a.counter !== b.counter) return a.counter < b.counter ? -1 : 1;
  if (a.node === b.node) return 0;
  return a.node < b.node ? -1 : 1;
}

export function serializeTimestamp(ts) {
  return `${String(ts.wall).padStart(15, "0")}.${String(ts.counter).padStart(6, "0")}@${ts.node}`;
}

export function parseTimestamp(text) {
  const match = /^(\d+)\.(\d+)@(.+)$/.exec(text);
  if (!match) throw new TypeError(`Invalid timestamp: ${text}`);
  return { wall: Number(match[1]), counter: Number(match[2]), node: match[3] };
}
