---
type: Decision
title: The outbound HTTP helpers live in @effected/http, an HTTP package, not a shared telemetry package
description: "The outbound HTTP metric family's recording rule and the propagation-off client, copied into five metrics modules and inlined at thirteen client sites, move into @effected/http as HttpMetrics and HttpTracing; each package keeps its own instruments. The subprocess recording module did not move with them, because it is not HTTP; it now lives in @effected/telemetry."
status: stable
tags:
  - architecture
  - observability
sources:
  - id: issue
    resource: https://github.com/spencerbeggs/effected/issues/1572
    title: "Instrument github-actions' own HTTP and guard the copied telemetry helpers"
  - id: owner
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-14T00:00:00Z"
  - id: http-module
    resource: ../modules/http.md
  - id: observability
    resource: ../conventions/observability-standards.md
  - id: http-metrics
    resource: ../../packages/http/src/HttpMetrics.ts
  - id: http-tracing
    resource: ../../packages/http/src/HttpTracing.ts
  - id: shared-package
    resource: ./shared-telemetry-package.md
  - id: core-http-client
    resource: ../../.repos/effect/packages/effect/src/http/HttpClient.ts
    title: "TracerPropagationEnabled is a Context.Reference; core ships no client combinator for it and no HTTP metrics"
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T01:39:52Z
x-okfit-integrity:
  generated:
    body: 52a3adda8e8f2e35
  verified:
    by: human:spencer
    at: 2026-12-14T18:36:57Z
    content: 52a1cb520645f234
verified:
  - by: human:spencer
    at: 2026-12-14T18:36:57Z
---

# The outbound HTTP helpers live in `@effected/http`

## Context

The kit telemetry design ruled out a shared telemetry runtime package: each library calls Effect core's primitives directly and declares its own instruments in its own `src/internal/metrics.ts` (see [observability standards](../conventions/observability-standards.md)). Under that ruling the outbound HTTP family's recording (`observeAttempt`, `methodTag`, `statusClass`, an `instrument` client transform) was copied into `github`, `jwt`, `npm`, `runtimes` and `s3`, and the client transform that turns core's `HttpClient.TracerPropagationEnabled` off was inlined at thirteen sites.[^issue] The copies had drifted: four carried a `"not-sent"` outcome that nothing produced, and `github` classified failures by a different rule, on purpose, because it reads the body inside the counted region. Core has no client combinator for the propagation reference and records no HTTP metrics of its own.[^core-http-client]

## Decision

Both helpers move into [`@effected/http`](../modules/http.md), and every copy moves onto them.[^owner]

- `HttpTracing.withoutPropagation(client)` is the one propagation-off transform.[^http-tracing]
- `HttpMetrics` holds the one recording rule: `methodTag`, `statusClass`, `observeAttempt`, `recordRetry`, `countRetries` (the per-run retry counter five sites had written by hand), and two client transforms that name the two meanings of `http.duration`: `instrument` (to the response headers, any failure carrying a response counted by its status) and `instrumentWithBody` (the body read inside the attempt, only a status error counted by its status).[^http-metrics]
- The instruments stay each package's own, named `effected.<segment>.http.*` and declared in its `metrics.ts`. A package hands them to `HttpMetrics` as one family, `const outbound = { ... } satisfies HttpInstruments`, and `pnpm spans:check` copies the recorded tags onto each instrument so handed.

`@effected/http` is an HTTP package, not the telemetry package the earlier ruling forbade: it owns HTTP behaviour (bounded body reads, the client every third-party call goes through) and records only the HTTP family, on instruments it is handed. It stays boundary tier with `effect` its only peer and no `node:` import, so `jwt` and `s3` keep running on workerd. Each consumer takes it as a regular `workspace:^` dependency: it holds no service and no shared instance.

The subprocess recording module (`SpawnMetrics.observeSpawn`, `SpawnMetrics.observeExit`) is not HTTP, so it did not move here. It stayed copied in `commands`, `git` and `github-actions` until [the shared telemetry package](shared-telemetry-package.md) was allowed, and lives there now. The two HTTP helpers stay in `http`.[^shared-package]

## Consequences

- One edit changes the HTTP tag rule for every package, and its tests live once, in `@effected/http`.
- `github-actions`' own clients (the cache and artifact backends, both blob stores, tool downloads and the OIDC token request) joined the outbound family with no new copy.
- A package that needs an HTTP behaviour the two transforms do not cover writes it over `HttpMetrics.observeAttempt`, never a fourth copy.
- `http.duration` still means two things; the transform a package uses, and its instrument's description, say which.

[^issue]: <https://github.com/spencerbeggs/effected/issues/1572>
[^owner]: conversation with the repository owner, 2026-12-14
[^core-http-client]: `.repos/effect/packages/effect/src/http/HttpClient.ts` — `TracerPropagationEnabled`, `transform`
[^http-tracing]: `packages/http/src/HttpTracing.ts`
[^http-metrics]: `packages/http/src/HttpMetrics.ts`
[^shared-package]: [A shared telemetry package, and still no wrapper](shared-telemetry-package.md)
