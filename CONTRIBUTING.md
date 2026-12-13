# Contributing to ZeroCloud

Thanks for helping make local-first boring (in the good way).

## Ground rules

- **Zero dependencies** in the core. Adapters and bindings may depend on
  their platform, never the other way around.
- **Convergence is sacred.** Any change to merge, clock, or sync logic
  needs a test that would fail without it — ideally one that simulates
  devices editing offline and reconnecting in different orders.
- **Small surface.** If a feature can be an adapter or an example
  instead of core API, it should be.

## Workflow

```bash
git clone https://github.com/novaesjoao-cloud/zerocloud.git
cd zerocloud
npm test          # node:test, no install step needed
npm run example   # two-device offline demo
```

1. Open an issue first for anything beyond a bug fix, so we can agree on
   the shape before you write code.
2. Keep PRs focused; one concern per PR.
3. Match the existing style: ESM, JSDoc on public API, no build step.

## Good first contributions

- Storage adapters (IndexedDB, SQLite, AsyncStorage)
- Framework bindings (React, Vue, Svelte)
- Convergence/property tests that try to break the merge
- Docs and translations

## Reporting security issues

Please do not open public issues for vulnerabilities. See
[SECURITY.md](SECURITY.md).
