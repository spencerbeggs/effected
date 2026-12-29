---
type: Module
title: "@effected/facts"
description: "A memoized derivation graph over Effect core's effect/reactivity: named sources, facts computed from them, keyed families of both, one-batch commits with early cutoff, failures and cycles as values, revisions, a run log and a snapshot, with the one configuration of the registry in which the memo and the cutoff hold fixed inside it."
status: draft
x-okfit-kind: package
resource: ../../packages/facts
x-okfit-layer: L1
tags:
  - architecture
  - performance
sources:
  - id: issue
    resource: https://github.com/spencerbeggs/effected/issues/1586
    title: "The request for a memoized derivation graph, and the probes of effect/reactivity"
  - id: graph
    resource: ../../packages/facts/src/internal/graph.ts
  - id: contract
    resource: ../../packages/facts/src/FactGraph.ts
  - id: pins
    resource: ../../packages/facts/__test__/registryPins.test.ts
    title: "One pin per effect/reactivity behaviour the graph relies on"
  - id: fuzz
    resource: ../../packages/facts/__test__/loopFuzz.property.test.ts
  - id: scale
    resource: ../../packages/facts/__test__/scale.test.ts
  - id: release
    resource: ../../packages/facts/__test__/loopRelease.test.ts
  - id: registry
    resource: ../../.repos/effect/packages/effect/src/reactivity/AtomRegistry.ts
    title: "The registry: nodes, batches, removal"
  - id: engine-decision
    resource: ../decisions/facts-over-effect-reactivity.md
generated:
  by: "claude-code/opus-5.5"
  at: 2026-12-29T00:47:56Z
x-okfit-integrity:
  generated:
    body: cf6564d554107ded
---

# @effected/facts

`@effected/facts` derives many values from many inputs and recomputes only what
a change reaches. It serves a long-lived process that sees one input change at a
time, such as a language server over a set of documents.[^issue] It was ported
from okfit's engine, which ran it first; okfit is its first consumer.

## Dependencies and IO

`effect` is the only peer, there is no dependency, no `node:` import
and no IO. The graph is synchronous: an Effect runs outside it and its result is
committed as a source. It defines no service and no layer, because a graph is a
value its owner makes and disposes of.

It records no spans and no metrics. Nothing in it is fallible in the Effect
sense, a commit is far too frequent to trace, and the run log already says what
ran.

## The surface

The root is two namespaces, each also a subpath. `FactGraph` holds `make`,
`set`, `label`, `nodeId`, the types of the graph (the graph `make` returns is
`FactGraph.FactGraph`) and `FactGraphUsageError`.[^contract] `FactError` holds
the errors of a failed fact, `FactError` and `FactCycleError`. The graph
constructs all three errors, so they are declared under `src/internal/`.

| Member | Contract |
| --- | --- |
| `source`, `fact` | Declare a named input and a named derived value. |
| `family`, `sourceFamily` | One fact or one source per string key: `get` creates on first use, `peek` answers an `Option` and never creates, `keys` lists, `remove` releases. A source family's `current(key)` answers an `Option` of the held member's value. A member's handle and snapshot node carry the family's `name` and the `key`; `changed` and messages use `name[key]`. |
| `commit(changes)` | One batch; answers `{ changed, recomputed }`. Never throws for a compute or an `equals` that did. |
| `get(fact)` | `Result<A, FactError>`. |
| `getOrThrow(fact)` | The value, with the fact's `FactError` thrown: for a caller to whom a failed fact is a defect. |
| `current`, `revision` | A source's value; when a node last changed, from one graph-wide counter. |
| `takeLog` | The runs made outside a commit since the last call. |
| `watch` | A handle whose `take` gives, once each and in the order noted, the ids of the nodes whose revision moved or that were released since the last take; `close` ends it. Each watch has its own list. Refused inside a compute. |
| `snapshot` | A core `Graph` of the live nodes. |
| `FactGraph.label(node)` | `name`, or `name[key]` for a family member: the text `changed`, messages and cycle paths use. Not an identity. |
| `FactGraph.nodeId(node)` | The id a watch tells a node by: a source's label, a plain fact's name, and `name`, a NUL and `key` for a family's fact, whose label a plain fact may share. |
| `removeSource`, `dispose` | Release a source with the members that read only it; release everything. |

`FactError` carries the root fact, its key and the thrown value. `FactCycleError` is
the cause when facts read each other. `FactGraphUsageError` is thrown for a
misuse, with one of eight reasons. All three are `Data.TaggedError`, the
[error standards](../conventions/error-standards.md)' fallback for a failure
that stays in memory with a payload no schema can describe: `cause` is whatever
was thrown.

## The fixed settings

Outside these the registry still answers, with the memo or the cutoff silently
gone, so the contract offers no way to choose otherwise.[^graph]

- **Plain facts are `keepAlive`.** A node nothing holds is dropped on the
  registry's next scheduler turn.
- **Equality is `Equal.equals`** unless a node gives its own; an atom's default
  is `Object.is`. An `equals` that throws counts as "not equal": an
  escaping throw leaves the old value in place on Effect 4.2.1, and fails the
  read or the write from 4.2.2 (PR 12058).
- **Every commit runs in `Atom.batch`.** Outside a batch an unobserved
  dependent is invalidated before the cutoff is known.
- **Facts are `Atom.setLazy(…, false)`.** From Effect 4.2.2 (PR 12000) a batch
  rebuilds only observed atoms, and `keepAlive` does not make one observed. A
  lazy fact would stay stale until its next read, so `commit` would report
  nothing recomputed and the cutoff would be lost. A fact that is not lazy
  behaves the same on 4.2.1. Mounting each fact was the alternative; it would
  hold a family member after it left its family.
- **Sources and family members are held by `registry.mount`,** because a
  `keepAlive` node has no public way out of the registry.
- **The compute stack and the commit flag are module-level,** because batch state
  is shared by every registry in the process.

`registryPins.test.ts` pins each upstream behaviour these rest on, with no
`FactGraph` in the file, so an Effect bump that changes one fails there by
name.[^pins]

## Rulings

**Failures are values.** A compute that throws makes its fact a failure, and a
fact that reads a failed fact fails with the same object. A failure the graph
raised inside a compute is kept on the compute's frame, so it wins even when the
compute catches the throw.

**A call that records no dependency is refused inside a compute.** `get`,
`current`, `revision`, `peek`, `keys` and `takeLog` fail there as
`get-inside-compute`. Recording a dependency on membership was the alternative
for `peek` and `keys`; it would add a hidden source per family, and the caller
already has the list of keys as an input.

**`read` works only while its own compute runs.** Called after an `await`, or
through a variable from inside another fact's compute, it would put the
dependency on a build that is over or on the wrong fact, and the fact that used
the value would be stale for good. It fails as `read-outside-compute`.

**`peek` returns `Option`,** by
[the lookup convention](../conventions/lookups-return-option.md). There is no
`has`: `Option.isSome` of a `peek` is that answer.

**A loop is a `FactCycleError` however it forms.** The compute stack catches facts
that read each other on their first computation. A loop a commit creates between
memoized facts never appears on the stack, so a fact that reads a computed fact
over an edge the registry does not hold yet walks that fact's dependencies. A
fact that closed a loop is evaluated again once the call has unwound, each in its
own batch, which records the dependency it could not record before and so lets a
later change recover it. Any two cycle failures compare equal, so facts round a
loop settle; `fact` and `path` are diagnostic only.

**A recompute bound of 64 ends what detection missed.** An acyclic graph can
reach it: a fact that reads a 100-link chain from its far end is rebuilt once per
link. The evaluation that follows gives it its real value.

**A member that left its family gives up its reads at once.** The registry
drops a node on its next turn and only when nothing reads it. Two leaks follow if
that is left alone. A commit before the turn computes the member again, and its
`family.get` calls create members nobody holds. And members that read each other
hold one another for ever and are recomputed by every commit. So a dropped member
that only dropped members can reach keeps its value and reads nothing; a caller
that kept the handle gets it rebuilt on its next read.[^release]

**`removeSource` releases a set or nothing.** The set is every family member
reachable from the source whose reads all end inside the set, found from the
largest candidate down so that members that read each other go together. Any
reader outside it refuses the call as `source-in-use`. A member that reads the
source and another node is such a reader, so it leaves its family first, after a
commit has made the plain facts stop reading it. The README gives the order and
`readme.test.ts` runs it.

**What loop detection costs is not observable.** `makeGraph` returns `walkStats`
for this package's tests. The public surface has no accessor for it: the number
follows the registry's edges, so a consumer's assertion on it would pin an
implementation detail.

## Known edges

- A fact can run more than once in a commit, and an early run can see inputs that
  are not yet up to date. Core rebuilds in the order invalidation reaches nodes,
  not in topological order.
- A cold read nests one call per fact. A chain of about 1,000 facts can overflow
  the stack, which arrives as a `FactError` with a `RangeError` cause.
- A `commit` inside a caller's own `Atom.batch` is deferred to the end of that
  batch, and a read before then can be stale. Batch state is not public, so the
  graph cannot refuse it.
- The run log grows until `takeLog` is called.

## Testing

`loopFuzz.property.test.ts` drives random graphs whose commits make and break
loops. It compares each fact with a fresh graph, with a reachability check that
shares no code with the graph, and with a recompute budget. A second property
removes every member and requires that only sources are left and that a commit
runs nothing.[^fuzz] The generator is a seeded one in the file, not `effect`'s
`Arbitrary`: a case is a history of commits whose next step depends on the edges
so far, and a seed in the failure message replays it. `scale.test.ts` asserts
counts over 2,000 sources and a 500-fact chain, never a time.[^scale]

[^issue]: <https://github.com/spencerbeggs/effected/issues/1586>
[^contract]: `packages/facts/src/FactGraph.ts`
[^graph]: `packages/facts/src/internal/graph.ts`; the registry side is
    `.repos/effect/packages/effect/src/reactivity/AtomRegistry.ts`.
[^pins]: `packages/facts/__test__/registryPins.test.ts`
[^release]: `packages/facts/__test__/loopRelease.test.ts`
[^fuzz]: `packages/facts/__test__/loopFuzz.property.test.ts`
[^scale]: `packages/facts/__test__/scale.test.ts`
