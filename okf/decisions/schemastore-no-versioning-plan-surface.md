---
type: Decision
title: No SchemaVersioning.plan surface
description: SchemaVersioning ships no separate planning function, because catalogUrls already sorts and dedupes the version set a plan would compute.
status: stable
sources:
  - id: versioning
    resource: ../../packages/schemastore/src/SchemaVersioning.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T00:12:40Z
x-okfit-integrity:
  generated:
    body: f96b3ea8c1c0496e
  verified:
    by: human:spencer
    at: 2027-01-02T01:23:51Z
    content: 08634476307236c4
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2027-01-02T01:23:51Z
---

# No SchemaVersioning.plan surface

## Context

A version-management module often grows a "plan" function that inspects
the current version set and proposes the next steps. `SchemaVersioning`
was considered for one.

## Decision

`SchemaVersioning` ships no `plan` function.

## Alternatives rejected

**Add `SchemaVersioning.plan` to enumerate or sequence pending version
transitions.** Rejected because `catalogUrls` already sorts and dedupes
the version set for the catalog entry it assembles — a separate planning
surface would only restate, under a new name, a computation the existing
catalog derivation already performs. Shipping both would create two
places that could disagree about what the version set looks like.

## Consequences

Consumers needing a view of the version set reach for `catalogUrls` (via
`CatalogEntry.make`) rather than a dedicated planning API, keeping
the version-set computation in one place.
