---
type: Decision
title: Checkout is a service, so a program that composes it can be tested with a double
description: Checkout is a Context.Service with a live layer and test doubles instead of two static functions; keeping the statics and adding a parallel service beside them were rejected.
status: draft
tags:
  - architecture
  - testing
  - github
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-08T00:00:00Z"
  - id: checkout-ts
    resource: ../../packages/github-actions/src/Checkout.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-09T19:44:24Z
x-okfit-integrity:
  generated:
    body: 457c2a31cb9b728c
---

# Checkout is a service, so a program that composes it can be tested with a double

## Context

`Checkout` was a class of statics: `Checkout.checkout` and `Checkout.cleanup`
were plain functions whose requirements (`Git`, the filesystem and the runner
services) sat in the `R` channel of each call. A program that
called one could only be tested by providing all of that, a real or in-memory
git included, because there was nothing to substitute for the call. Every
other stateful service in the package ships `makeTest` and `layerTest`. The
repository owner made the call on 2026-12-08, noting that `Checkout` had no
consumer yet, so the change broke no one.[^owner-ruling]

## Decision

`Checkout` is a `Context.Service` whose shape, `CheckoutShape`, has
`checkout(options)` (requiring only `Scope`) and `cleanup(options?)` (no error,
no requirements). `fromInputs`, `inputs` and `writeOutputs` stay statics, since
they need no service. The `Checkout.checkout` and `Checkout.cleanup` statics no
longer exist.

- `Checkout.layer` requires `Git`, `FileSystem`, `Path`, `ChildProcessSpawner`,
  `SecureRandom`, `ActionEnvironment`, `ActionOutputs`, `ActionState` and
  `ActionLogger`; it needs no HTTP or GitHub API client, because the checkout
  reads the remote with git (see
  [that decision](checkout-reads-the-remote-with-git.md)). It picks exactly
  those out of the context once, with `Context.pick`, and provides them to
  each call. The rest of the calling fiber's context (the span, the log level,
  `ActionEnvironment.withEnv` overrides, `Git.withRunOptions`, the retry
  policy) is still read per call: providing the whole build-time context to
  each call would replace those with whatever was current when the layer was
  built.[^checkout-ts] A call's own `options.retry` schedule takes precedence
  over the retry policy read from the context; without it the call-time
  policy applies.
- `ActionRuntime.layer` does not provide `Checkout`, because it needs `Git`. An
  action passes `Checkout.layer.pipe(Layer.provide(Git.layer))` as
  `Action.run`'s extra layer, and uses `Layer.provideMerge` when the program
  also uses `Git`. The post entry's call is
  `Checkout.use((checkout) => checkout.cleanup())`.
- `Checkout.makeTest` and `layerTest(overrides?)` die on an unstubbed member,
  like every double in the package. `Checkout.recording(answer?)` returns
  `{ layer, checkouts(), cleanups() }` and journals each call's options.

## Alternatives rejected

- **Keep the statics.** A program composing a checkout stays untestable without
  real git, and the package's own rule that every stateful member has a double
  would have an exception for its largest one.
- **Add a service beside the statics.** Two ways to check out, with a seam that
  only the service path honours: a program written against the static would
  bypass any double provided for the service. With no consumer to migrate,
  carrying both bought nothing.[^owner-ruling]

## Consequences

- A breaking change to `Checkout`'s call shape, with no consumer yet to
  migrate.
- Credentials with the `"action"` lifetime are removed when the caller's
  `Scope` closes, so `Scope` remains the one requirement of `checkout`.

[^owner-ruling]: conversation with the repository owner, 2026-12-08
[^checkout-ts]: `packages/github-actions/src/Checkout.ts`
