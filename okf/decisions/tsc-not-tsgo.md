---
type: Decision
title: "The typechecker: tsc, not tsgo"
description: Every package's types:check runs tsc --noEmit against catalog:effected; @effect/tsgo is never added to a package even though the catalog entry still exists.
status: deprecated
superseded_by: effect-language-service.md
tags:
  - dx
sources:
  - id: pnpm-workspace
    resource: ../../pnpm-workspace.yaml
generated:
  by: "okfit/claude-code"
  at: 2026-12-01T02:02:17Z
x-okfit-integrity:
  generated:
    body: 4eba39f07f39b770
  verified:
    by: human:spencer
    at: 2026-12-03T04:41:44Z
    content: 00b8ca28b34cac2f
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2026-11-10T00:32:33Z
  - by: human:spencer
    at: 2026-12-02T00:23:24Z
  - by: human:spencer
    at: 2026-12-03T04:41:44Z
---

# The typechecker: tsc, not tsgo

## Context

Every package's `types:check` script is `tsc --noEmit`, backed by
`typescript: catalog:effected`. `@effect/tsgo` survives only as a
`pnpm-workspace.yaml` catalog entry with no consumer — a leftover from an
earlier direction rather than a live option.

## Decision

Do not add `@effect/tsgo` to a new package's `devDependencies`. Copying a
sibling package's manifest gets this right automatically, since no
sibling depends on it; this decision exists so nobody reintroduces it
from memory, reasoning that a `tsgo`-named catalog entry implies an
intended migration.

## Alternatives rejected

- **Adopt `@effect/tsgo` package-by-package as packages are scaffolded.**
  Rejected: the catalog entry is retained without an adoption plan behind
  it, and the root `tsconfig.json`'s `skipLibCheck: true` override exists
  specifically because a third-party package's declaration file breaks
  `tsc`'s root-program check, a class of failure a full migration to
  `tsgo` has not been evaluated against.

## Consequences

A `pnpm peers check` or catalog audit that finds `@effect/tsgo` listed
with zero consumers is expected state, not drift to repair. Removing the
catalog entry entirely is a separate, larger decision than this one and
has not been made.
