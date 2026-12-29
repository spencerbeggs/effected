# @effected/facts

A memoized derivation graph: `FactGraph.make()` gives named sources, facts computed from them, keyed families of both, one-batch commits with early cutoff, failures as values, revisions, a run log and a snapshot. It is a contract over Effect core's `effect/reactivity` (`Atom`, `AtomRegistry`), not an engine of its own.

**Design doc:** `@./okf/modules/facts.md`. Load when: changing the contract, a fixed setting, loop detection or how members are released. The choice of engine is `@./okf/decisions/facts-over-effect-reactivity.md`.

`effect` is the only peer, there are no dependencies, and there is no `node:` import. `@effected/testing` is a devDependency for the test depth.

## Layout

| Module | What it owns |
| --- | --- |
| `src/FactGraph.ts` | the public types, `make`, `set`, `label`, `nodeId`; re-exports `FactGraphUsageError` and `UsageReason` |
| `src/FactError.ts` | re-exports `FactError` and `FactCycleError` |
| `src/internal/factError.ts`, `factGraphUsageError.ts` | the errors, declared here because `graph.ts` constructs them |
| `src/internal/graph.ts` | the implementation; `makeGraph` also takes `loopWalk` and returns `walkStats`, for tests only |
| `src/internal/snapshot.ts` | the registry's nodes as a core `Graph` |

## Rules that are load-bearing

- **Five settings are fixed, never options.** Plain facts are `keepAlive`. Facts compare with `Equal.equals` (an atom's own default is `Object.is`). Every commit runs in `Atom.batch`. Sources and family members are held by `registry.mount`, not `keepAlive`, because a kept-alive node has no public way out. The compute stack and commit flag are module-level, because `Atom.batch` state is process-wide. Lose one and the memo or the cutoff goes with no error.
- **Every Effect behaviour relied on has a pin in `__test__/registryPins.test.ts`**, written against `effect/reactivity` with no `FactGraph` in it. Rely on a new one, add a pin. After an Effect bump run that file first: a failure names what moved.
- **A compute never throws into the registry.** Its atom holds a `Result`. A failure the graph raised inside a compute is kept on the frame, so it wins even when the compute catches it.
- **A call that reads without recording a dependency is refused inside a compute** (`current`, `revision`, `peek`, `keys`, `takeLog`, `get`), and `read` is refused outside its own compute. Either one would memoize a stale value silently.
- **A member that left its family gives up its reads** (`retire`). The registry alone would keep it until its next turn, so a commit in between would compute it and its `family.get` calls would make members nobody asked for; and it would keep a loop of members for ever. `revive` undoes it for a caller that kept the handle.
- **Loop detection and the recompute bound are separate.** The stack catches loops on a first computation, the walk over new edges catches loops a commit makes, and `MAX_RECOMPUTES` only ends what both missed.

```bash
pnpm vitest run packages/facts/
EFFECTED_TEST_DEPTH=full pnpm vitest run packages/facts/__test__/loopFuzz.property.test.ts
pnpm build --filter @effected/facts
```

`loopFuzz.property.test.ts` holds each live graph to a fresh one, to a reachability check that shares no code with the graph, and to a recompute budget. `scale.test.ts` asserts counts, never times.
