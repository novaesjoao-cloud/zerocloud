# Sync protocol

The wire protocol is intentionally tiny. Implement these two endpoints
in any stack and ZeroCloud clients will sync against your server.

## Concepts

- **Namespace**: an isolated operation log, usually one user or tenant.
  Sent as the `x-zerocloud-namespace` header on every request.
- **Cursor**: the server's monotonic sequence number. Clients remember
  the last cursor they saw and ask only for newer operations.
- **Operation**: the JSON object described in
  [ARCHITECTURE.md](ARCHITECTURE.md). Servers must store and return
  operations verbatim; they must not interpret or rewrite them.

## Endpoints

### `POST /sync/push`

Headers: `x-zerocloud-namespace`, optional `authorization: Bearer …`

```jsonc
// request
{ "ops": [ /* operations */ ] }

// response 200
{ "ok": true, "cursor": 1234 }
```

Pushing an operation the server already has (same `id`) is a no-op.
Servers should deduplicate by operation id.

### `GET /sync/pull?since=<cursor>`

```jsonc
// response 200
{ "ops": [ /* operations with seq > since, in seq order */ ], "cursor": 1234 }
```

`cursor` is the server's current head sequence, even when `ops` is
empty, so clients can advance their watermark.

### `GET /health`

```jsonc
{ "ok": true }
```

## Client algorithm

1. Push all locally pending operations; clear the pending set on 200.
2. Pull since the stored cursor; apply each op (idempotent,
   order-independent); store the returned cursor.
3. On any failure, keep pending ops and cursor untouched; retry with
   backoff. Nothing is ever lost by a failed sync.

## Server checklist for production

- [ ] Implement authorization: verify the caller's session/JWT and that
      they own the namespace. Return `401` otherwise.
- [ ] Persist the log (SQLite/Postgres) — the reference server is
      in-memory.
- [ ] Enforce payload size limits and rate limits per namespace.
- [ ] Serve over HTTPS only.
- [ ] Back up the log; it is the sync source of truth between devices.
