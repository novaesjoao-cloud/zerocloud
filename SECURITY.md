# Security Policy

## Supported versions

ZeroCloud is pre-1.0; security fixes land on the latest release.

## Reporting a vulnerability

Please report vulnerabilities privately via GitHub Security Advisories
("Report a vulnerability" under the repository's Security tab) instead
of opening a public issue. Include a minimal reproduction if possible.

We aim to acknowledge reports within a few days and to ship fixes with
credit to the reporter (unless you prefer anonymity).

## Scope notes

- The reference sync server ships without authorization by default and
  documents that loudly; running it in production without an
  `authorize` hook is a deployment issue, not a vulnerability.
- Merge correctness issues (replicas diverging, lost updates outside
  documented LWW semantics) are treated as security-relevant: they break
  the integrity guarantee users rely on.
