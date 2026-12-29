---
id: "0060"
title: "facts: FactGraph and FactError are module namespaces, FactFailure is FactError and FactCycle is FactCycleError"
kind: breaking
shows: typed
applies:
  "@effected/facts": ">=0.3.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(Change|CommitResult|Compute|Fact|Family|NodeOptions|Read|Recomputed|SnapshotNode|Source|SourceFamily|Watch|FactCycle|FactFailure|FactGraphUsageError|UsageReason)[[:space:]]*([,}]|[[:space:]]as[[:space:]])[^;]*from[[:space:]]+[\"']@effected/facts[\"']", "^[[:space:]]*(type[[:space:]]+)?(NodeOptions|Recomputed|SnapshotNode|SourceFamily|CommitResult|FactCycle|FactFailure|FactGraphUsageError|UsageReason)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/facts[\"'].*)?$", "[\"']Fact(Failure|Cycle)[\"']"]
exclude: ["*.md"]
---

- `@effected/facts` now exports two namespaces, `FactGraph` and `FactError`, in place of a flat list. Each namespace is also a subpath: `import * as FactGraph from "@effected/facts/FactGraph"`. Check the names against the installed `.d.ts`.
- `FactGraph` is still a name you can import from the root, but it is now a namespace. `FactGraph.make`, `set`, `label` and `nodeId` are written as before. The type of a graph is `FactGraph.FactGraph`: write it where `FactGraph` was a type. The compiler reports each such use; no search pattern finds them.
- The failure of a fact is `FactError.FactError` and the cycle that causes one is `FactError.FactCycleError`. Their `_tag` values changed with their names: `"FactFailure"` is `"FactError"` and `"FactCycle"` is `"FactCycleError"`. Change every `catchTag`, `catchTags` key and `_tag` comparison; on a value typed `unknown` the compiler does not report a stale tag.
- `FactGraphUsageError` keeps its name and tag, and is reached as `FactGraph.FactGraphUsageError`.
- `NodeOptions` is `FactGraph.Options`.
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
| `NodeOptions` | `FactGraph.Options` |
| `Read` | `FactGraph.Read` |
| `Recomputed` | `FactGraph.Recomputed` |
| `SnapshotNode` | `FactGraph.SnapshotNode` |
| `Source` | `FactGraph.Source` |
| `SourceFamily` | `FactGraph.SourceFamily` |
| `Watch` | `FactGraph.Watch` |
| `FactGraphUsageError` | `FactGraph.FactGraphUsageError` |
| `UsageReason` | `FactGraph.UsageReason` |
| `FactFailure` | `FactError.FactError` |
| `FactCycle` | `FactError.FactCycleError` |
