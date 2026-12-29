# @effected/facts

A memoized derivation graph. Declare named sources, and facts computed from them. A commit recomputes only the facts a change reaches, and stops at a fact whose new result equals its old one. It is a contract over core's `effect/reactivity` (`Atom`, `AtomRegistry`), fixed in the one configuration where the memo and the cutoff hold. No IO: `effect` is the only peer, and there is no service, no layer and no `node:` import.

Use it in a long-lived process that derives many values from many inputs and sees one change at a time: a language server, a watch mode, a build planner. Do not use it for a one-shot run (nothing is persisted), for an asynchronous compute, or as a cache with expiry or a size limit (core `Cache`, or `@effected/store`).

## Import

```ts
import { FactError, FactGraph } from "@effected/facts";
// Under esbuild, import the module subpath instead, to drop the members you do not use:
// import * as FactGraph from "@effected/facts/FactGraph";
```

`FactGraph` is a namespace: `make`, `set`, `label`, `nodeId`, `FactGraphUsageError`, `UsageReason` and the types `Change`, `CommitResult`, `Compute`, `Fact`, `Family`, `Options`, `Read`, `Recomputed`, `SnapshotNode`, `Source`, `SourceFamily` and `Watch`. The type of a graph is `FactGraph.FactGraph`. `FactError` holds `FactError` and `FactCycleError`. Rolldown drops unused members from a root import; esbuild needs the subpath.

## Core API

- **`FactGraph.make()`**: an empty graph. Nothing in it is an Effect; every call is synchronous.
- **`source(name, initial, { equals? })`** and **`fact(name, (read) => value, { equals? })`**: an input and a derived value. The default equality is `Equal.equals`, so a fresh but structurally equal object is "unchanged".
- **`sourceFamily(name, (key) => initial)`** and **`family(name, (key) => (read) => value)`**: one node per string key. `get(key)` creates on first use, `peek(key)` is an `Option` and never creates, `keys()` lists, `remove(key)` releases. A member handle of either has the family's `name` and its `key`; `commit(...).changed` lists a source member as `name[key]`.
- **`commit([FactGraph.set(source, value), …])`**: one batch, answering `{ changed, recomputed }`. It never throws because a compute or an `equals` did.
- **`get(fact)`**: `Result<A, FactError.FactError>`. **`getOrThrow(fact)`**: the value, throwing the `FactError.FactError`, where a failed fact is a defect. **`sourceFamily.current(key)`**: an `Option` of a held member's value, creating nothing. **`current(source)`**: its value. **`revision(node)`**: when it last changed, from one graph-wide counter.
- **`takeLog()`**: what ran outside a commit. **`snapshot()`**: the live nodes as a core `Graph`, ready for `Graph.toMermaid`. **`FactGraph.label(node)`**: a handle, a snapshot node or a `recomputed` entry as `name` or `name[key]`, as `changed` and messages write it.
- **`watch()`**: a handle whose `take()` gives the ids of the nodes whose revision moved, or that were released, since the last take, each once and in order; `close()` ends it. **`FactGraph.nodeId(node)`** is the id of a handle or snapshot node: a source's label, a plain fact's name, `name\0key` for a family's fact. Use it to redo only what a change reached, in place of scanning every stored result.
- **`removeSource(source)`**: releases a source with every family member that reads only it. **`dispose()`**: releases everything.

## Usage

```ts
import { FactGraph } from "@effected/facts";
import { Result } from "effect";

const graph = FactGraph.make();
const files = graph.sourceFamily("file", () => "");
const paths = graph.source<ReadonlyArray<string>>("paths", ["a.md"]);
const title = graph.family("title", (path) => {
  const file = files.get(path); // made here, outside the compute function
  return (read) => read(file).split("\n")[0] ?? "";
});
const contents = graph.fact("contents", (read) => read(paths).map((path) => read(title.get(path))));

graph.commit([FactGraph.set(files.get("a.md"), "Alpha\nbody")]);
Result.getOrThrow(graph.get(contents)); // ["Alpha"]
graph.commit([FactGraph.set(files.get("a.md"), "Alpha\nedited")]).recomputed; // [{ name: "title", key: "a.md" }]
```

## Gotchas

- **Membership is an input.** `peek`, `keys`, `current`, `revision`, `takeLog` and `get` fail inside a compute function (`get-inside-compute`), because they record no dependency. Commit the list of keys to a source and read that.
- **A source-family member cannot be created inside a compute function.** Get it before anything reads the fact that needs it. Getting it in a fact family's `build` is not enough: when a compute calls that family's `get` for a new key, `build` runs inside the compute, the call is refused (`get-inside-compute`), and the new member keeps that failure until `remove(key)`. A fact-family member whose `build` creates no source can be created there.
- **`read` works only while its own compute function runs.** After an `await`, or inside another fact's compute, it throws `read-outside-compute`.
- **A compute that throws is a value, not an exception.** `FactError.FactError`'s `fact` and `key` name the fact that threw, not the one you asked for, and `.cause` is what was thrown. Catching a failed dependency inside a compute does not save the fact.
- **A cycle is a `FactError.FactError` with a `FactError.FactCycleError` cause**, and a commit that breaks it recovers. Its `path` is for people: do not branch on it.
- **A fact can run more than once in a commit**, and an early run can see inputs not yet up to date. Keep computes pure, and read a long chain from its near end.
- **`removeSource` refuses with `source-in-use`** while a plain fact, or a member that reads another node too, reads the source. It removes nothing, and its message names the reader. Release in this order: commit the key list without the key, so plain facts stop reading the members; `family.remove(key)` for each member that reads another node too; then the source. Members that read only the source go with it.
- **The cost of loop detection is internal.** No call reports it. Assert on `recomputed` and `takeLog`, which count compute runs.
- **`takeLog` grows until it is called.**
- **Never mutate a value the graph holds**, and never call `commit` inside your own `Atom.batch`.
- **It rests on an unstable Effect module.** Take it and `effect` from the same catalog.
