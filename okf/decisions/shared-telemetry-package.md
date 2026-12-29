---
type: Decision
title: A shared telemetry package, and still no wrapper around Effect.fn
description: "The telemetry helpers copied from package to package live in one pure package, @effected/telemetry, which reverses the 2026-12-04 ruling against a shared telemetry runtime package; it ships pipeables and pure helpers, never opens or names a span, and consumers take it as a regular dependency."
status: draft
tags:
  - architecture
  - observability
sources:
  - id: issue
    resource: https://github.com/spencerbeggs/effected/issues/1818
    title: "Strip the success value from the span exits the kit records"
  - id: owner
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-12-26T00:00:00Z
  - id: module
    resource: ../modules/telemetry.md
  - id: observability
    resource: ../conventions/observability-standards.md
  - id: span-seal-test
    resource: ../../packages/telemetry/__test__/SpanSeal.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T01:39:52Z
x-okfit-integrity:
  generated:
    body: 5da98320a3dc365e
---

# A shared telemetry package, and still no wrapper around `Effect.fn`

## Context

The kit telemetry design of 2026-12-04 ruled out a shared telemetry runtime package and a wrapper around `Effect.fn` or `Effect.withSpan`: each library calls Effect core's primitives and declares its own instruments. What the libraries still had in common was then copied. By 2026-12-26 nine packages carried a byte-identical output veil, thirteen a `CauseMessage.fromUnknown`, two an `ErrorType.fromCause` and three the subprocess recording module, with root tests whose only work was to fail when a copy drifted. The next rule, that a span ends without its success value, needed one more helper at about 500 sites.[^issue]

## Decision

The owner's ruling, 2026-12-26: one shared package, [`@effected/telemetry`](../modules/telemetry.md), holds those helpers.[^owner]

- **No wrapper. That half of the earlier ruling stands.** The package ships pipeables and pure helpers. It never opens a span, names one or declares an instrument, so every span site keeps the literal name `pnpm spans:check` and grep read.
- **`SpanSeal.seal` strips a success at the site, last inside the span; failures keep flowing.** It rewrites what the span's `end` receives and never ends the span.[^span-seal-test] The sites that already veil stay veiled.
- **`effect` is its only peer, it has no dependency, and it has no `node:` import**, so the packages that run on Cloudflare workerd take it.
- **A regular `workspace:^` dependency, never a peer.** It holds no service and no shared-instance contract; [the module concept](../modules/telemetry.md#dependencies-and-io) covers the veil's `WeakMap`.
- **Free-standing named exports, one module per concern**, so a package that wants one helper bundles one helper.

## Alternatives rejected

- **Keep copying, with drift tests.** Every new shared rule costs a copy per package and a root test, and the copies had already spread to modules that are not telemetry-shaped (`CauseMessage.fromUnknown`).
- **A wrapper that opens the span and seals it.** The scanner and grep would lose the literal name at the site, and `Effect.fn`'s own inference would be re-declared.
- **A seal that ends the span early.** It ends the caller's span at a site that opened none; the module concept has the comparison.
- **Put the helpers in `kit` or `source`.** `source` has no `effect` peer, and `kit` is the front ends' package, which no library may depend on.

## Consequences

- One edit changes the veil, the subprocess tag rule or the cause read for every package, and a fix re-releases every consumer.
- Packages that had no kit dependency (`files`, `http`, `jsonl`, `lsp`) have one.
- `kit`'s `TelemetryRedaction` stays in `kit`, and `github-actions` keeps its copy of that rule and of the log-cause read, each held by its root test.
- The outbound HTTP helpers stay in [`http`](outbound-http-helpers-in-http.md).

[^issue]: <https://github.com/spencerbeggs/effected/issues/1818>
[^owner]: conversation with the repository owner, 2026-12-26
[^span-seal-test]: `packages/telemetry/__test__/SpanSeal.test.ts` — the suite titled "never ends a span"
