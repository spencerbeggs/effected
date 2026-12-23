# Reactivity as a derivation graph

`effect/reactivity`'s `Atom` and `AtomRegistry` are a memoized derivation graph: values derived from other values, recomputed only where a change reaches, with early cutoff when a recompute yields an equal value. Nothing in them needs a UI. Reach for them before you hand-roll a dependency graph, an invalidation pass or a memo table over derived facts (a language server's per-document analysis, a build planner, a fact graph over a repository).

**On the kit, reach for `@effected/facts` first.** It is a contract over this module for exactly this job: it fixes the configuration below, returns failures and cycles as values, releases keyed members when you say, and logs what it recomputed. Its compute functions are synchronous. Use the module directly for state bound to a UI, for an atom that runs an Effect, or where you cannot add the package. The package's page is `facts.md` in the `effected-packages` skill.

The module is `@stability unstable`: confirm every name below in the installed `effect/src/reactivity/` before you call it.

## The one configuration that works

Every part below is load-bearing. Leave one out and the graph still answers, with the memo or the cutoff silently gone.

- **Retain every node with `Atom.keepAlive`,** sources and derived atoms alike. A node nothing retains is removed on the registry's next scheduler turn: a source that is not kept alive loses the value you set and reads its initial value again.
- **Compare derived atoms with `Atom.withEquality(atom, Equal.equals)`.** The default comparison is `Object.is`, so a derived atom that builds a new object or array on every recompute always reads as changed, and every dependent recomputes.
- **Make every derived atom not lazy with `Atom.setLazy(atom, false)`.** A batch rebuilds only the atoms something observes, and `keepAlive` does not count. A lazy atom that nothing observes is marked stale, and its dependents with it, before anything is compared: each reruns on its next read, and the cutoff is lost.
- **Make every write inside `Atom.batch(() => …)`.** Outside a batch, a write propagates without early cutoff: dependents recompute even when the derived value in between compared equal.

```ts
import { Equal } from "effect"
import { Atom, AtomRegistry } from "effect/reactivity"

const registry = AtomRegistry.make()

const source = Atom.keepAlive(Atom.make(2))
const derived = <A>(atom: Atom.Atom<A>) =>
  Atom.setLazy(Atom.keepAlive(Atom.withEquality(atom, Equal.equals)), false)
const parity = derived(Atom.make((get) => ({ even: get(source) % 2 === 0 })))
const label = derived(Atom.make((get) => (get(parity).even ? "even" : "odd")))

registry.get(label)
Atom.batch(() => registry.set(source, 4))
registry.get(label) // parity recomputed and compared equal: label did not recompute
```

## Sharp corners

- **A keyed family needs its own lifetime.** A `keepAlive` node has no public removal. For a family keyed by something with a lifetime (an open document, a workspace package), retain each member with `registry.mount(atom)` and call the returned release when the key goes. `Atom.family` releases a member only through a `WeakRef`, which is garbage collection, not your key's lifetime.
- **A compute that throws is not a typed failure.** `registry.get` rethrows the raw exception, the result is not memoized (the next `get` runs the compute again), and a batched commit rethrows after its writes applied. Catch inside the compute and return a value that says what failed.
- **`Atom.batch` is not scoped to a registry.** Its state is module-global, so a batch around writes to one registry also defers another registry's propagation.
- **An Effect inside an atom turns every dependent into an `AsyncResult`,** whose equality sees the `waiting` flag flip on each run. For a graph of facts, run the Effect outside the graph and write its result into a source atom.
- **There is no sweep.** A write recomputes only the nodes it reaches, so the cost of one edit does not grow with the size of the graph.

## Inspecting the graph

`registry.getNodes()` returns every live node, and each node carries its `parents` and `children`. Feed them to core's `Graph.directed` for a topological order, cycle detection, or `Graph.toMermaid` to draw it. `registry.has(atom)` says whether a node is live without creating one.
