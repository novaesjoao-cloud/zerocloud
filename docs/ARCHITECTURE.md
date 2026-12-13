# Architecture

ZeroCloud is an operation-based, local-first document store. This
document explains the model, the merge rules, and the trade-offs —
including the ones we chose on purpose.

## The model

State is never mutated directly. Every change appends an immutable
**operation** to a local log:

```jsonc
{
  "id": "op_…",              // globally unique, makes apply idempotent
  "collection": "todos",
  "docId": "…",
  "type": "set",             // or "delete"
  "fields": { "done": true },// field-level payload for "set"
  "ts": { "wall": 1797…, "counter": 3, "node": "phone" }
}
```

The materialized view (what `collection.all()` returns) is derived by
folding operations. The log is the source of truth and the unit of sync.

## Timestamps: Hybrid Logical Clocks

Each device runs a [Hybrid Logical Clock](https://cse.buffalo.edu/tech-reports/2014-04.pdf)
(HLC): wall-clock milliseconds plus a logical counter, merged with
remote timestamps on receipt. Properties we rely on:

- **Monotonic per device**, even if the wall clock jumps backwards.
- **Causally consistent**: if device B saw A's operation before writing,
  B's timestamp is greater than A's.
- **Totally ordered** with the nodeId tie-breaker, so every replica
  picks the same winner for a conflict without communicating.

## Merge rules

| Situation | Result |
| --- | --- |
| Concurrent edits, different fields | Both survive (field-level merge) |
| Concurrent edits, same field | Higher HLC timestamp wins, everywhere |
| Delete vs. older edit | Document stays deleted (tombstone) |
| Delete vs. newer edit | Document resurrects with the newer fields |
| Duplicate operation | No-op (seen-set by op id) |
| Out-of-order operations | Same final state (merge is commutative) |

Formally, each field is a last-writer-wins register and each document a
map of registers plus a tombstone register — a state-based CRDT
equivalent, replicated as operations.

### What LWW cannot do

Last-writer-wins discards the losing value of a same-field conflict. For
collaborative text, counters, or sets, you want a richer CRDT
(Automerge/Yjs). ZeroCloud targets the much larger class of apps —
CRUD, forms, dashboards, field work, point of sale — where per-field
LWW matches user intent ("the latest edit is the truth") and keeps the
mental model at zero. Richer types are on the roadmap as opt-in field
types, not a rewrite.

## Sync

The server stores operations per **namespace** (typically one user or
tenant) and stamps each with a monotonic sequence number. Clients push
pending ops and pull everything after their cursor. See
[PROTOCOL.md](PROTOCOL.md).

Because merge is deterministic and idempotent:

- The server needs no business logic and never resolves conflicts.
- Retries are always safe; partial failures heal on the next sync.
- Any transport works — HTTP today, WebSocket/WebRTC tomorrow — without
  touching the merge layer.

## Storage

Adapters persist `{ ops, meta }` (nodeId, pull cursor, pending op ids).
Built-ins: memory, `localStorage`, JSON file (atomic replace). The
interface is three async methods; IndexedDB and SQLite adapters are
planned.

The operation log grows until compaction. Compaction (snapshotting
materialized state + dropping ops older than every replica's cursor) is
roadmap work; at indie scale a JSON log is comfortably small for a long
time, and we would rather ship correct merge first.

## Security model

- Namespaces isolate tenants; the server's `authorize` hook is where
  session/JWT verification and ownership checks belong. **Never run the
  reference server without it in production.**
- The client treats the server as untrusted for correctness: a malicious
  or buggy server can withhold operations but cannot forge a merge
  outcome, because timestamps and merge rules are evaluated locally.
  (It *can* inject operations if it can write to a namespace — hence
  authorize, and hence E2E-encrypted namespaces on the roadmap.)
- Operation payloads are plain JSON; encrypt at the transport layer
  (HTTPS) today.
