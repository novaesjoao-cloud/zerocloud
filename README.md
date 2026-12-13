<p align="center">
  <img src="assets/banner.svg" alt="ZeroCloud — applications independent of the cloud" width="100%">
</p>

<p align="center">
  <a href="https://github.com/novaesjoao-cloud/zerocloud/actions/workflows/ci.yml"><img src="https://github.com/novaesjoao-cloud/zerocloud/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white" alt="Node >= 18">
  <img src="https://img.shields.io/badge/dependencies-zero-brightgreen" alt="Zero dependencies">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License">
  <a href="README.pt-BR.md"><img src="https://img.shields.io/badge/docs-pt--BR-yellow" alt="Docs em português"></a>
</p>

<p align="center">
  <strong>Your server went down. Your app didn't notice.</strong><br>
  ZeroCloud is a local-first framework for building applications that keep
  working when the network — or your whole backend — is unavailable.
  Operations are stored on the device, synchronized when connectivity
  returns, and conflicts between devices resolve themselves.
</p>

---

## Why ZeroCloud?

Local-first is the right architecture and a painful adoption curve. CRDT
libraries make you learn merge theory; sync services make you rent their
cloud. ZeroCloud's bet is different:

| | ZeroCloud | CRDT libraries | Hosted sync |
| --- | --- | --- | --- |
| Works fully offline | ✅ | ✅ | ⚠️ partial |
| Conflict resolution built in | ✅ field-level | ✅ | ✅ |
| Server you own, one file | ✅ | ❌ bring your own | ❌ their cloud |
| Dependencies | **zero** | several | SDK + account |
| Time to first sync | **minutes** | days | hours |
| Cost at indie scale | your cheapest VPS | your time | per-seat pricing |

Built for small developers and indie teams who want local-first without a
distributed-systems degree — or a monthly bill.

## Quickstart

```bash
npm install zerocloud
```

```js
import { ZeroCloud, HttpTransport, LocalStorageAdapter } from "zerocloud";

const db = new ZeroCloud({
  storage: new LocalStorageAdapter(),          // survives reloads
  transport: new HttpTransport("https://sync.yourapp.com", {
    namespace: currentUser.id,                  // isolate each user
    token: sessionToken,
  }),
});

const todos = db.collection("todos");

// Works offline. Works online. Same code.
const id = await todos.insert({ title: "Buy milk", done: false });
await todos.update(id, { done: true });
console.log(todos.all());

// When connectivity returns:
await db.syncWithRetry();
```

Run the two-device demo (no server needed):

```bash
git clone https://github.com/novaesjoao-cloud/zerocloud.git
cd zerocloud && npm run example
```

## Your own sync server, in one file

The server is deliberately dumb: it stores operations and hands them
back. All conflict resolution happens on the client, deterministically —
so the server is trivial to self-host, audit, or replace.

```js
import { createSyncServer } from "zerocloud/server";

createSyncServer({
  // Verify your session/JWT and that the caller owns the namespace.
  authorize: (req, namespace) => verifySession(req, namespace),
}).listen(8787);
```

No accounts with us. No lock-in. If ZeroCloud disappeared tomorrow, your
data is a JSON operation log on your users' devices and your server.

## How it works

```mermaid
flowchart LR
    subgraph Phone["📱 Phone (offline)"]
        A[App] --> B[(Local op log)]
    end
    subgraph Laptop["💻 Laptop (offline)"]
        C[App] --> D[(Local op log)]
    end
    B -- "push / pull on reconnect" --> S{{Sync server<br/>stores ops, resolves nothing}}
    D -- "push / pull on reconnect" --> S
    B -. "deterministic merge<br/>HLC + field-level LWW" .- D
```

1. **Every mutation is an operation** — immutable, timestamped with a
   [Hybrid Logical Clock](docs/ARCHITECTURE.md), appended to a local log.
2. **Merging is per-field last-writer-wins.** Two devices editing
   different fields of the same document offline both keep their edits.
   Same field? The higher timestamp wins — identically on every replica,
   no coordination, no lost-update roulette.
3. **Deletes are tombstones.** A later edit resurrects; an earlier one
   doesn't. Operations are idempotent and order-independent, so sync can
   retry safely forever.

Deep dives: [Architecture](docs/ARCHITECTURE.md) ·
[Sync protocol](docs/PROTOCOL.md)

## Features

- 📴 **Offline by default** — reads and writes never touch the network
- 🔄 **Sync on reconnect** — push/pull with cursors, retries, backoff + jitter
- 🧩 **Field-level conflict resolution** — concurrent edits merge, not clobber
- 💾 **Pluggable storage** — memory, `localStorage`, JSON file, or your own adapter
- 🖥️ **Zero-dependency server** — one file, namespace isolation, auth hook
- 🔔 **Change subscriptions** — react to local and remote edits alike
- 🪶 **Zero dependencies, ~700 lines of core** — read it in an afternoon
- 🧪 **Tested convergence** — offline edits, conflicts, tombstones, restarts, HTTP

## API at a glance

```js
const db = new ZeroCloud({ nodeId?, storage?, transport? });
await db.ready();

const col = db.collection("name");
await col.insert(doc)        // -> id
await col.update(id, fields) // field-level merge
await col.remove(id)         // tombstone
col.get(id)                  // -> doc | null
col.all()                    // -> doc[]
col.subscribe(listener)      // -> unsubscribe

await db.sync()              // -> { pushed, pulled }
await db.syncWithRetry({ retries, baseDelayMs })
db.pendingCount              // ops waiting to push
```

Full types ship in [`src/index.d.ts`](src/index.d.ts).

## Roadmap

- [x] Core store: op log, HLC, field-level merge, tombstones
- [x] Storage adapters: memory, localStorage, file
- [x] HTTP transport + zero-dependency sync server
- [ ] IndexedDB adapter (browser persistence at scale)
- [ ] SQLite-backed server + operation compaction
- [ ] React / Vue bindings (`useCollection`)
- [ ] End-to-end encrypted namespaces
- [ ] Presence & ephemeral state (who's online, cursors)

## Contributing

Issues and PRs are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
Good first contributions: storage adapters, framework bindings, docs
translations, and convergence test cases that try to break the merge.

## License

[MIT](LICENSE) © João Novaes

<p align="center"><sub>Built in Brazil 🇧🇷 · <a href="README.pt-BR.md">Leia em português</a></sub></p>
