# @effected/facts

[![npm](https://img.shields.io/npm/v/@effected%2Ffacts?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/facts)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

A memoized derivation graph for Effect. Declare named sources, and facts computed from them. A change recomputes only the facts it reaches, and stops at a fact whose new result equals its old one.

```ts
import { FactGraph } from "@effected/facts";
import { Result } from "effect";

const graph = FactGraph.make();
const files = graph.sourceFamily("file", () => "");
const paths = graph.source<ReadonlyArray<string>>("paths", ["a.md", "b.md"]);

const title = graph.family("title", (path) => {
  const file = files.get(path);
  return (read) => read(file).split("\n")[0] ?? "";
});
const contents = graph.fact("contents", (read) => read(paths).map((path) => read(title.get(path))));

graph.commit([
  FactGraph.set(files.get("a.md"), "Alpha\nFirst body"),
  FactGraph.set(files.get("b.md"), "Beta"),
]);
console.log(Result.getOrThrow(graph.get(contents)));
// => [ 'Alpha', 'Beta' ]

// The title did not change, so the change stops there and "contents" is not computed again.
console.log(graph.commit([FactGraph.set(files.get("a.md"), "Alpha\nSecond body")]).recomputed);
// => [ { name: 'title', key: 'a.md' } ]
```

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, still in `0.x`
> development.
>
> **Stability: unstable.** This package rests on `effect/reactivity`, which Effect
> marks unstable, and its own API may change across `0.x` releases. Pin an exact
> version. Full policy:
> [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## When to use it

Use it in a long-lived process that derives many values from many inputs and sees one input change at a time: a language server, a watch mode, a build planner.

Do not use it when:

- **You run once and exit.** Nothing is persisted. A new process computes everything again, so a one-shot command pays for the bookkeeping and gains nothing.
- **A computation is asynchronous or is an Effect.** Compute functions are synchronous and return plain values. Run the effect outside the graph, then commit its result to a source.
- **You want a cache with expiry, a size limit or eviction.** A fact is kept until you remove it or dispose of the graph. Core's `Cache`, or `@effected/store` for one on disk, does that.
- **You bind state to a user interface.** Use Effect's `Atom` and `AtomRegistry` directly.
- **You cannot take an unstable dependency.** The module underneath can change in any Effect minor.

## Install

```bash
npm install @effected/facts effect
```

```bash
pnpm add @effected/facts effect
```

Requires Node.js >=24.11.0. `effect` is a peer dependency. ESM-only: import it from an ES module. There is no `node:` import.

The peer range covers one minor of `effect`, because the module underneath can change in the next. A peer warning after you move to a newer minor means this pair is untested: update `@effected/facts` with it.

## What it adds to `effect/reactivity`

`Atom` and `AtomRegistry` already track reads and cut off equal values, but only in one configuration. Outside it the memo or the cutoff is lost, and nothing reports it. This package fixes that configuration and adds the rest of the contract:

- **Facts are kept with no subscriber**, and compared with `Equal.equals`, so a fact can return a new object or array each time.
- **Every commit is one batch.** A fact that reads 100 sources changed together runs once.
- **Failures are values.** `get` returns a `Result`, and a commit never throws because a compute function did.
- **Cycles are found**, whether facts read each other on their first computation or a commit makes them. A commit that breaks the cycle recovers them.
- **Keyed families** create a member on first use and release it when you say.
- **Revisions and a run log** say what changed and what ran.

## Sources, facts and families

| Call | What it declares |
| --- | --- |
| `graph.source(name, initial, options?)` | An input. Change it with `graph.commit([FactGraph.set(source, value)])`. |
| `graph.fact(name, compute, options?)` | A derived value. `compute` gets a `read` function and records what it reads. |
| `graph.sourceFamily(name, initial, options?)` | One source per string key, starting at `initial(key)`. A member has the family's `name` and its `key`, as a fact member does. |
| `graph.family(name, build, options?)` | One fact per string key, computed by `build(key)`. |

`FactGraph` is a namespace: `make`, `set`, `label`, `nodeId`, the types of the graph and `FactGraphUsageError`. The graph that `make` returns has the type `FactGraph.FactGraph`. The errors of a failed fact are in the `FactError` namespace.

Each namespace is also a subpath, such as `@effected/facts/FactGraph`. Rolldown drops the members you do not use from a root import. esbuild keeps them all, so with esbuild import the module subpath:

```ts
import * as FactGraph from "@effected/facts/FactGraph";
```

Names are unique in a graph. `options.equals` replaces `Equal.equals` for that node.

Both families have the same four methods:

- `get(key)` gives the member, and creates it on first use.
- `peek(key)` gives an `Option` of the member, and never creates one.
- `keys()` lists the members held now.
- `remove(key)` releases one.

A source family also has `current(key)`: an `Option` of the held member's value, which never creates a member.

`graph.get(fact)` answers a `Result`. Where a failed fact is a bug in your program, `graph.getOrThrow(fact)` gives the value and throws the fact's `FactError.FactError`.

A fact family's `get` works inside a compute function, with one exception: when `build(key)` calls a source family's `get` for a member that does not exist yet, that call is refused (`get-inside-compute`), because a source cannot be created while a compute runs. The fact whose compute asked fails with that error, and the new member holds it too until `remove(key)` drops it. Create the source members first, as the first example does when it commits to `files.get("a.md")` before anything reads `contents`.

`peek` and `keys` throw inside a compute function. They record no dependency, so a fact that used one would keep a stale answer. Commit the list of keys to a source and read that, as `paths` does above.

## Failures

```ts
import { FactError, FactGraph } from "@effected/facts";
import { Result } from "effect";

const graph = FactGraph.make();
const json = graph.source("json", "{");
const parsed = graph.fact("parsed", (read) => JSON.parse(read(json)) as unknown);
const size = graph.fact("size", (read) => Object.keys(read(parsed) as object).length);

const result = graph.get(size);
if (Result.isFailure(result)) {
  console.log(result.failure.fact); // "parsed": the fact that threw, not the one you asked for
  console.log(result.failure.cause instanceof FactError.FactCycleError); // false: it is the SyntaxError
}

graph.commit([FactGraph.set(json, '{"a":1}')]);
console.log(Result.getOrThrow(graph.get(size))); // 1
```

A misuse of the graph is a defect instead. It throws `FactGraph.FactGraphUsageError`, whose `reason` names the rule. Inside a compute function the same error becomes that fact's failure.

## Releasing what you no longer need

- `graph.removeSource(source)` releases a source with every family member that reads only it. It refuses, and removes nothing, while any other fact reads the source.
- `family.remove(key)` releases one member.
- `graph.takeLog()` returns and clears the log of facts computed outside a commit. The log grows until you take it.
- `graph.dispose()` releases everything.

## Watching what moved

`graph.watch()` opens a handle that notes every node whose revision moves and every node that is released. `take()` returns the ids noted since the last take, each once and in the order first noted, and clears the list. A consumer that keeps something per node, such as a result per document, can redo only what `take()` names.

```ts
const watch = graph.watch();
graph.commit([FactGraph.set(json, '{"a":1,"b":2}')]);
for (const id of watch.take()) {
  // id === FactGraph.nodeId(node) for each node that moved or was released
}
watch.close();
```

A fact is noted at its first result and then only when a new result is unequal to the old one, so an early cutoff is not noted. `FactGraph.nodeId(node)` gives the id of a handle or a snapshot node: a source's label, a plain fact's name, and the name and key around a NUL character for a family's fact. Each watch keeps its own list, which grows until it is taken, so close one you no longer read.

A member that reads the source and something else, such as a fact over your config, does not go with the source, and neither does a plain fact. Either one makes `removeSource`, and `remove` on a source family, throw `source-in-use`. Its message names the fact that still reads the source. Release the readers first:

```ts
// `report` is a plain fact that reads `paths`, then title.get(path) and problems.get(path) for each.
// `title` reads the file only. `problems` reads the file and the config.
graph.commit([FactGraph.set(paths, ["b.md"])]); // 1. plain facts stop reading the members of "a.md"
problems.remove("a.md"); // 2. each member that reads another node too
files.remove("a.md"); // 3. the source, and with it title's member
```

A refusal removes nothing, so you can make the missing step and call again. `remove` on a family of facts never throws `source-in-use`.

## Limits

- **A fact can run more than once in one commit**, and an early run can see some inputs before they are brought up to date. Its last run sees them all. Keep compute functions free of side effects.
- **Read a long chain from its near end.** A fact that reads the far end of a chain first runs about once for each link.
- **A first read nests one call per fact.** A chain of about 1,000 facts that nothing has computed yet can overflow the stack. The fact then holds a `FactError.FactError` whose `cause` is a `RangeError`.
- **Finding cycles has a cost you cannot read.** A commit that makes a fact read another for the first time can walk that other fact's dependencies. No call reports how often, and no option turns it off. `recomputed` and `takeLog` count the compute functions that ran, which is the number to assert on.
- **Treat values as immutable.** The graph cannot see a value changed in place.
- **Do not call `commit` inside an `Atom.batch` of your own.** The recompute waits for that batch to end, and reads until then can be stale.

## License

[MIT](LICENSE)
