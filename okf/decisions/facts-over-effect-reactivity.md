---
type: Decision
title: The fact graph is a contract over effect/reactivity, not an engine of its own
description: "@effected/facts puts named sources, facts and families in front of Effect core's unstable Atom and AtomRegistry and fixes the one configuration in which memos and early cutoff hold, rather than hand-rolling a derivation engine or telling consumers to use atoms directly."
status: draft
tags:
  - architecture
  - performance
sources:
  - id: issue
    resource: https://github.com/spencerbeggs/effected/issues/1586
    title: "The request, and the probe that measured effect/reactivity against it"
  - id: facts-module
    resource: ../modules/facts.md
  - id: registry
    resource: ../../.repos/effect/packages/effect/src/reactivity/AtomRegistry.ts
  - id: pins
    resource: ../../packages/facts/__test__/registryPins.test.ts
generated:
  by: "claude-code/opus-5.5"
  at: 2026-12-18T23:43:54Z
x-okfit-integrity:
  generated:
    body: 12f1b0923437434f
---

# The fact graph is a contract over effect/reactivity

## Context

A consumer needed derived values that recompute only where a change reaches. The
request first asked for a derivation engine. Core's `effect/reactivity` already
tracks reads, batches writes and cuts off equal values, and a probe showed it
meets the need in one configuration.[^issue] Outside that configuration the memo
or the cutoff is lost with no error. Effect marks the module unstable.

## Decision

[`@effected/facts`](../modules/facts.md) is a contract over `Atom` and
`AtomRegistry`. It fixes the configuration, and adds what the registry lacks:
failures as values, cycle detection and recovery, keyed lifetimes, revisions and
a run log. No atom or registry appears in its public types, so the engine can be
replaced behind it. One test pins each registry behaviour it relies on.[^pins]

## Alternatives rejected

- **A hand-rolled engine.** The first probe took about 550 lines and would make
  every invalidation bug the kit's own, beside a core module that does the job.
- **No package, only a skill page on the configuration.** The page exists. It
  cannot stop a caller from forgetting one setting, and the failure is silent.
- **Exposing the registry.** A caller could then write outside a batch, which is
  the mistake the package exists to prevent.

## Consequences

- An Effect minor can break the package. The pins name the behaviour that moved.
- The graph inherits the registry's rebuild order, so a fact can run more than
  once in a commit.
- The graph reads the registry's public node fields (`parents`, `children`,
  `currentState()`) to find loops and to release members.

[^issue]: <https://github.com/spencerbeggs/effected/issues/1586>
[^pins]: `packages/facts/__test__/registryPins.test.ts`
