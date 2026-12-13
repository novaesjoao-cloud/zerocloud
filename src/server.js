import { createServer } from "node:http";

/**
 * ZeroCloud sync server — zero dependencies, one file.
 *
 *   import { createSyncServer } from "zerocloud/server";
 *   createSyncServer({ authorize }).listen(8787);
 *
 * Endpoints:
 *   POST /sync/push          { ops }        -> { ok, cursor }
 *   GET  /sync/pull?since=N                 -> { ops, cursor }
 *   GET  /health                            -> { ok: true }
 *
 * Data is partitioned by the `x-zerocloud-namespace` header. The
 * `authorize(req, namespace)` hook decides who may access a namespace —
 * return false to reject with 401. **Always implement authorize in
 * production** (e.g. verify a session/JWT and check it owns the
 * namespace). Without it, anyone who knows a namespace name can sync it.
 *
 * This reference server keeps operations in memory. For production,
 * persist the log (SQLite/Postgres) behind the same two endpoints —
 * see docs/PROTOCOL.md.
 */
export function createSyncServer({ authorize } = {}) {
  /** @type {Map<string, {log: {seq:number, op:object}[], seq:number, ids:Set<string>}>} */
  const namespaces = new Map();

  const bucketFor = (name) => {
    let bucket = namespaces.get(name);
    if (!bucket) {
      bucket = { log: [], seq: 0, ids: new Set() };
      namespaces.set(name, bucket);
    }
    return bucket;
  };

  const sendJson = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const readBody = (req) =>
    new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > 10 * 1024 * 1024) {
          reject(new Error("payload too large"));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });

  return createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    try {
      if (url.pathname === "/health") {
        return sendJson(res, 200, { ok: true });
      }
      if (url.pathname !== "/sync/push" && url.pathname !== "/sync/pull") {
        return sendJson(res, 404, { error: "not found" });
      }

      const namespace = req.headers["x-zerocloud-namespace"] || "default";
      if (authorize && !(await authorize(req, namespace))) {
        return sendJson(res, 401, { error: "unauthorized" });
      }
      const bucket = bucketFor(namespace);

      if (url.pathname === "/sync/push" && req.method === "POST") {
        const { ops } = JSON.parse(await readBody(req));
        if (!Array.isArray(ops)) {
          return sendJson(res, 400, { error: "expected { ops: [...] }" });
        }
        for (const op of ops) {
          if (!op?.id || bucket.ids.has(op.id)) continue;
          bucket.ids.add(op.id);
          bucket.seq += 1;
          bucket.log.push({ seq: bucket.seq, op });
        }
        return sendJson(res, 200, { ok: true, cursor: bucket.seq });
      }

      if (url.pathname === "/sync/pull" && req.method === "GET") {
        const since = Number(url.searchParams.get("since") ?? 0) || 0;
        const ops = bucket.log
          .filter((entry) => entry.seq > since)
          .map((entry) => entry.op);
        return sendJson(res, 200, { ops, cursor: bucket.seq });
      }

      return sendJson(res, 405, { error: "method not allowed" });
    } catch (err) {
      return sendJson(res, 500, { error: String(err?.message ?? err) });
    }
  });
}
