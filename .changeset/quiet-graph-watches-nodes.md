---
"@effected/facts": minor
---

## Features

### `graph.watch()` names what moved

A consumer that keeps something per node, such as a result per document, can now ask the graph which nodes changed instead of diffing snapshots. `graph.watch()` opens a `Watch` handle (the type is exported from the root) with two members: `take()` and `close()`.

```ts
const watch = graph.watch();
graph.commit([FactGraph.set(json, '{"a":1,"b":2}')]);
for (const id of watch.take()) {
  // id === FactGraph.nodeId(node) for each node that moved or was released
}
watch.close();
```

* A watch notes a source set to a different value, a fact's first result, and a fact recomputed to a result unequal to the one before. A recompute that cuts off early is not noted
* A watch also notes each node that is released: a family's `remove`, `removeSource` and the members that go with the source, so a consumer can drop what it kept for them
* `take()` returns the ids once each, in the order first noted, and clears the list
* Each watch keeps its own list and sees only what happens after it opened; the list grows until it is taken, so close a watch you no longer read
* `watch()` and `take()` are refused inside a compute function with `get-inside-compute`

### `FactGraph.nodeId(node)`

The id a watch tells a node by. It takes a handle or a snapshot node: a source's label, a plain fact's name, and `name`, a NUL character and `key` for a family's fact.

### `label` and `nodeId` take an optional key

`FactGraph.label` and `FactGraph.nodeId` accept `key?: string | undefined`, so a record whose key is optional needs no retyping before it is passed in.

### `graph.getOrThrow(fact)`

`get` with the failure thrown, for a caller to whom a failed fact is a defect. It returns the fact's value and throws the `FactFailure` itself, so `fact`, `key` and `cause` are there to read. Refused inside a compute function, as `get` is.

### `sourceFamily.current(key)`

An `Option` of the value of the source held for `key`, in place of `peek(key)` followed by `graph.current(member)`. A miss is `Option.none()`: it creates no member and does not call `initial`.

## Documentation

* The README gains a "Watching what moved" section
* The README states that a fact family's `get` fails inside a compute function when its `build` creates a missing source-family member, and what to do about it: create the source members first
* `getOrThrow`'s TSDoc notes that it throws after the computes have logged, so a caller that drains `takeLog` after each read does it in a `finally`

Closes okfit ask A27. Refs #1753.
