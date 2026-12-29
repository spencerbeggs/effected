---
id: "0060"
title: "facts: everything is under the FactGraph namespace, FactFailure is FactError, FactCycle is FactCycleError and getOrThrow is getUnsafe"
kind: breaking
shows: typed
applies:
  "@effected/facts": ">=0.3.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(Change|CommitResult|Compute|Fact|Family|NodeOptions|Read|Recomputed|SnapshotNode|Source|SourceFamily|Watch|FactCycle|FactFailure|FactGraphUsageError|UsageReason)[[:space:]]*([,}]|[[:space:]]as[[:space:]])[^;]*from[[:space:]]+[\"']@effected/facts[\"']", "^[[:space:]]*(type[[:space:]]+)?(NodeOptions|Recomputed|SnapshotNode|SourceFamily|CommitResult|FactCycle|FactFailure|FactGraphUsageError|UsageReason)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/facts[\"'].*)?$"]
exclude: ["*.md"]
---

- `@effected/facts` now exports one namespace, `FactGraph`, in place of a flat list. It is also a subpath: `import * as FactGraph from "@effected/facts/FactGraph"`. Check the names against the installed `.d.ts`.
- `FactGraph` is still a name you can import from the root, but it is now a namespace. `FactGraph.make`, `set`, `label` and `nodeId` are written as before. The type of a graph is `FactGraph.FactGraph`: write it where `FactGraph` was a type. The compiler reports each such use; no search pattern finds them.
- The failure of a fact is `FactGraph.FactError` and the cycle that causes one is `FactGraph.FactCycleError`. Their `_tag` values changed with their names; the entry for the tags covers the strings.
- `FactGraphUsageError` keeps its name and tag, and is reached as `FactGraph.FactGraphUsageError`.
- The method `getOrThrow` of a graph is `getUnsafe`. The compiler reports a call on a typed graph. No search pattern is given, because `Result.getOrThrow` and `Option.getOrThrow` from `effect` keep their names: change only the calls on a graph.
- `NodeOptions` keeps its name and is reached as `FactGraph.NodeOptions`.
- An import of `Change`, `Compute`, `Fact`, `Family`, `Read`, `Source` or `Watch` on its own line of a multi-line import is not found by the search. Let the typecheck report it.
- Under esbuild, import the module subpath to drop the members you do not use. Rolldown drops them from a root import too.
- Rename:

| Was | Is |
| --- | --- |
| `FactGraph` (value) | `FactGraph` (namespace) |
| `FactGraph` (type) | `FactGraph.FactGraph` |
| `Change` | `FactGraph.Change` |
| `CommitResult` | `FactGraph.CommitResult` |
| `Compute` | `FactGraph.Compute` |
| `Fact` | `FactGraph.Fact` |
| `Family` | `FactGraph.Family` |
| `Read` | `FactGraph.Read` |
| `Recomputed` | `FactGraph.Recomputed` |
| `SnapshotNode` | `FactGraph.SnapshotNode` |
| `Source` | `FactGraph.Source` |
| `SourceFamily` | `FactGraph.SourceFamily` |
| `Watch` | `FactGraph.Watch` |
| `UsageReason` | `FactGraph.UsageReason` |
| `FactGraphUsageError` | `FactGraph.FactGraphUsageError` |
| `FactFailure` | `FactGraph.FactError` |
| `FactCycle` | `FactGraph.FactCycleError` |
| `graph.getOrThrow(fact)` | `graph.getUnsafe(fact)` |
