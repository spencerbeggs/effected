# @effected/facts

## 0.2.4

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.2.3

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.2.2

### Bug Fixes

- `commit` recomputes every computed fact its changes reach on Effect 4.2.2 too. That release leaves an atom that nothing observes stale at the end of a batch, so a commit answered an empty `recomputed`, a fact's revision did not move and a watch was told nothing until the fact was next read. Values read with `get` were not affected [#1802][#1802]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.2.1

### Documentation

- `FactGraph.nodeId` says the revision counter is graph-wide: a family member that is removed and built again has a revision larger than any the removed one had, so a caller that keys results by id and judges staleness by revision is safe. [#1767][#1767]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1767]: https://github.com/spencerbeggs/effected/pull/1767

## 0.2.0

### Features

#### `graph.watch()` names what moved

- A consumer that keeps something per node, such as a result per document, can now ask the graph which nodes changed instead of diffing snapshots. `graph.watch()` opens a `Watch` handle (the type is exported from the root) with two members: `take()` and `close()`.

```ts
const watch = graph.watch();
graph.commit([FactGraph.set(json, '{"a":1,"b":2}')]);
for (const id of watch.take()) {
  // id === FactGraph.nodeId(node) for each node that moved or was released
}
watch.close();
```

- A watch notes a source set to a different value, a fact's first result, and a fact recomputed to a result unequal to the one before. A recompute that cuts off early is not noted
- A watch also notes each node that is released: a family's `remove`, `removeSource` and the members that go with the source, so a consumer can drop what it kept for them
- `take()` returns the ids once each, in the order first noted, and clears the list
- Each watch keeps its own list and sees only what happens after it opened; the list grows until it is taken, so close a watch you no longer read
- `watch()` and `take()` are refused inside a compute function with `get-inside-compute`

#### `FactGraph.nodeId(node)`

- The id a watch tells a node by. It takes a handle or a snapshot node: a source's label, a plain fact's name, and `name`, a NUL character and `key` for a family's fact.

#### `label` and `nodeId` take an optional key

- `FactGraph.label` and `FactGraph.nodeId` accept `key?: string | undefined`, so a record whose key is optional needs no retyping before it is passed in.

#### `graph.getOrThrow(fact)`

- `get` with the failure thrown, for a caller to whom a failed fact is a defect. It returns the fact's value and throws the `FactFailure` itself, so `fact`, `key` and `cause` are there to read. Refused inside a compute function, as `get` is.

#### `sourceFamily.current(key)`

- An `Option` of the value of the source held for `key`, in place of `peek(key)` followed by `graph.current(member)`. A miss is `Option.none()`: it creates no member and does not call `initial`.

### Documentation

- The README gains a "Watching what moved" section

- The README states that a fact family's `get` fails inside a compute function when its `build` creates a missing source-family member, and what to do about it: create the source members first

- `getOrThrow`'s TSDoc notes that it throws after the computes have logged, so a caller that drains `takeLog` after each read does it in a `finally`

- Closes okfit ask A27. Refs #1753. [#1759][#1759]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1759]: https://github.com/spencerbeggs/effected/pull/1759

## 0.1.0

### Features

- First release of `@effected/facts`: a memoized derivation graph. Declare named sources and the facts computed from them, and a commit recomputes only the facts it reaches.

```ts
import { FactGraph } from "@effected/facts";

const graph = FactGraph.make();
const text = graph.source("text", "# Title");
const title = graph.fact("title", (read) => read(text).split("\n")[0]);

graph.get(title);
graph.commit([FactGraph.set(text, "# Title\nA body.")]).recomputed;
// [{ name: "title", key: undefined }]: facts that read "title" are not computed again
```

- A fact whose new result is `Equal.equals` to its old one stops the change there, and a node can supply its own `equals`

- `family` and `sourceFamily` hold one fact or source per key: `get` creates on first use, `peek` answers an `Option` without creating, `remove` releases

- `get` returns a `Result`. A compute function that throws, a failed dependency and a cycle are all a `FactFailure`, and a commit never throws because of one

- Cycles are found however they form, and recover when a commit breaks them

- `revision`, `takeLog` and `snapshot` say when a node changed, what ran, and what the graph looks like, and `FactGraph.label` writes a node as `name` or `name[key]`

- `removeSource` releases a source with every family member that reads only it

- Compute functions are synchronous and nothing is persisted. The package rests on `effect/reactivity`, which Effect marks unstable. [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750
