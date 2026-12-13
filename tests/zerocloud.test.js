import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  ZeroCloud,
  MemoryHub,
  MemoryStorage,
  FileStorage,
  HttpTransport,
  HybridLogicalClock,
  compareTimestamps,
  serializeTimestamp,
  parseTimestamp,
} from "../src/index.js";
import { createSyncServer } from "../src/server.js";

test("insert, get, update, remove work fully offline", async () => {
  const db = new ZeroCloud();
  const todos = db.collection("todos");
  const id = await todos.insert({ title: "Ship ZeroCloud", done: false });
  assert.equal(todos.get(id).title, "Ship ZeroCloud");

  await todos.update(id, { done: true });
  assert.deepEqual(todos.all(), [{ id, title: "Ship ZeroCloud", done: true }]);

  await todos.remove(id);
  assert.equal(todos.get(id), null);
  assert.deepEqual(todos.all(), []);
});

test("two devices converge after editing offline", async () => {
  const hub = new MemoryHub();
  const phone = new ZeroCloud({ nodeId: "phone", transport: hub.transport() });
  const laptop = new ZeroCloud({ nodeId: "laptop", transport: hub.transport() });

  // Both create data with no connection between them.
  const a = await phone.collection("notes").insert({ text: "from phone" });
  const b = await laptop.collection("notes").insert({ text: "from laptop" });

  await phone.sync();
  await laptop.sync();
  await phone.sync(); // pick up laptop's note

  assert.equal(phone.collection("notes").all().length, 2);
  assert.equal(laptop.collection("notes").all().length, 2);
  assert.equal(phone.collection("notes").get(b).text, "from laptop");
  assert.equal(laptop.collection("notes").get(a).text, "from phone");
});

test("concurrent edits to different fields both survive (field-level merge)", async () => {
  const hub = new MemoryHub();
  const a = new ZeroCloud({ nodeId: "a", transport: hub.transport() });
  const b = new ZeroCloud({ nodeId: "b", transport: hub.transport() });

  const id = await a.collection("docs").insert({ title: "Draft", body: "..." });
  await a.sync();
  await b.sync();

  // Offline, each edits a different field of the same document.
  await a.collection("docs").update(id, { title: "Final" });
  await b.collection("docs").update(id, { body: "Hello world" });

  await a.sync();
  await b.sync();
  await a.sync();

  for (const db of [a, b]) {
    assert.deepEqual(db.collection("docs").get(id), {
      id,
      title: "Final",
      body: "Hello world",
    });
  }
});

test("concurrent edits to the same field resolve deterministically", async () => {
  const hub = new MemoryHub();
  const a = new ZeroCloud({ nodeId: "a", transport: hub.transport() });
  const b = new ZeroCloud({ nodeId: "b", transport: hub.transport() });

  const id = await a.collection("docs").insert({ title: "v0" });
  await a.sync();
  await b.sync();

  await a.collection("docs").update(id, { title: "from a" });
  await b.collection("docs").update(id, { title: "from b" });

  await a.sync();
  await b.sync();
  await a.sync();

  // Whichever timestamp wins, both replicas must agree.
  assert.equal(
    a.collection("docs").get(id).title,
    b.collection("docs").get(id).title,
  );
});

test("delete wins over older edits; newer edit resurrects", async () => {
  const hub = new MemoryHub();
  const a = new ZeroCloud({ nodeId: "a", transport: hub.transport() });
  const b = new ZeroCloud({ nodeId: "b", transport: hub.transport() });

  const id = await a.collection("docs").insert({ title: "x" });
  await a.sync();
  await b.sync();

  await b.collection("docs").remove(id);
  await b.sync();
  await a.sync();
  assert.equal(a.collection("docs").get(id), null);

  await a.collection("docs").update(id, { title: "back again" });
  await a.sync();
  await b.sync();
  assert.equal(b.collection("docs").get(id).title, "back again");
});

test("sync is idempotent and pending ops are tracked", async () => {
  const hub = new MemoryHub();
  const db = new ZeroCloud({ transport: hub.transport() });
  await db.collection("c").insert({ n: 1 });
  assert.equal(db.pendingCount, 1);

  const first = await db.sync();
  assert.equal(first.pushed, 1);
  assert.equal(db.pendingCount, 0);

  const second = await db.sync();
  assert.equal(second.pushed, 0);
  assert.equal(db.collection("c").all().length, 1);
});

test("state persists across restarts (FileStorage)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "zerocloud-"));
  const path = join(dir, "db.json");
  try {
    const first = new ZeroCloud({ storage: new FileStorage(path) });
    const id = await first.collection("todos").insert({ title: "persist me" });
    const nodeId = first.nodeId;

    const second = new ZeroCloud({ storage: new FileStorage(path) });
    await second.ready();
    assert.equal(second.collection("todos").get(id).title, "persist me");
    assert.equal(second.nodeId, nodeId); // stable device identity
    assert.equal(second.pendingCount, 1); // unsynced op survived restart
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("subscribers are notified of local and remote changes", async () => {
  const hub = new MemoryHub();
  const a = new ZeroCloud({ nodeId: "a", transport: hub.transport() });
  const b = new ZeroCloud({ nodeId: "b", transport: hub.transport() });

  const events = [];
  b.collection("notes").subscribe((e) => events.push(e));

  await b.collection("notes").insert({ text: "local" });
  await a.collection("notes").insert({ text: "remote" });
  await a.sync();
  await b.sync();

  assert.deepEqual(
    events.map((e) => e.origin),
    ["local", "remote"],
  );
});

test("HTTP transport + reference server, with namespace isolation and auth", async () => {
  const server = createSyncServer({
    authorize: (req) => req.headers.authorization === "Bearer secret-token",
  });
  await new Promise((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const opts = { namespace: "user-1", token: "secret-token" };
    const a = new ZeroCloud({ nodeId: "a", transport: new HttpTransport(base, opts) });
    const b = new ZeroCloud({ nodeId: "b", transport: new HttpTransport(base, opts) });

    await a.collection("notes").insert({ text: "over http" });
    await a.sync();
    await b.sync();
    assert.equal(b.collection("notes").all()[0].text, "over http");

    // Wrong token is rejected.
    const intruder = new ZeroCloud({
      transport: new HttpTransport(base, { namespace: "user-1", token: "wrong" }),
    });
    await assert.rejects(() => intruder.sync(), /HTTP 401/);

    // Another namespace sees nothing.
    const other = new ZeroCloud({
      transport: new HttpTransport(base, { namespace: "user-2", token: "secret-token" }),
    });
    await other.sync();
    assert.equal(other.collection("notes").all().length, 0);
  } finally {
    server.close();
  }
});

test("hybrid logical clock is monotonic and merges remote time", () => {
  const clock = new HybridLogicalClock("n1");
  const t1 = clock.now();
  const t2 = clock.now();
  assert.ok(compareTimestamps(t2, t1) > 0);

  const future = { wall: t2.wall + 60_000, counter: 5, node: "n2" };
  const t3 = clock.receive(future);
  assert.ok(compareTimestamps(t3, future) > 0);

  assert.deepEqual(parseTimestamp(serializeTimestamp(t3)), t3);
});

test("syncWithRetry recovers from transient failures", async () => {
  const hub = new MemoryHub();
  const inner = hub.transport();
  let failures = 2;
  const flaky = {
    async push(ops) {
      if (failures-- > 0) throw new Error("offline");
      return inner.push(ops);
    },
    pull: (since) => inner.pull(since),
  };
  const db = new ZeroCloud({ transport: flaky });
  await db.collection("c").insert({ n: 1 });
  const result = await db.syncWithRetry({ retries: 5, baseDelayMs: 1 });
  assert.equal(result.pushed, 1);
});

test("memory storage round-trips through a new instance", async () => {
  const storage = new MemoryStorage();
  const a = new ZeroCloud({ storage });
  const id = await a.collection("c").insert({ v: 42 });
  const b = new ZeroCloud({ storage });
  await b.ready();
  assert.equal(b.collection("c").get(id).v, 42);
});
