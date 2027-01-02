---
id: "0253"
title: "walker: one namespace per module, so descend is Descend.descend, confineReal is Confine.real, and WalkerSyncOps is SyncPort.Ops"
kind: breaking
shows: typed
applies:
  "@effected/walker": ">=0.42.0"
detect: ["(^|[^A-Za-z0-9_.\"'])(DescendOptions|DescendRecordOptions|DescendResult|DescendEntry|DescendEntriesResult|DescendSyncOptions|DescendSyncRecordOptions|WalkerSyncFileSystem|WalkerSyncOps|WalkerSyncPath|WalkerSyncStats|CompileAndExpandOptions|ConfineOptions|ConfineByRegionOptions|ConfineRegion|confineRelative|confineRelativeResult|confineReal|confineRealSync)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.\"'])(descendEntries|descendSync|descendEntriesSync|DescendError|UnreadableDirectory|SkippedLink|compileAndExpand|GlobExpansionError|relativeWithin|relativeWithinSync|RelativeWithinOptions|PathEscapeError|PathEscapeReason|confineByRegion|confineByRegionSync|RegionPath|RegionEscapeError|RegionEscapeReason|AscendOptions|AscendSyncOptions|AscendWithinSyncOptions|AscendToMarkerOptions|AscendToMarkerSyncOptions|UpwardMatches|UpwardAccepted|UpwardAcceptCache|FindUpwardSyncWithOptions|FindUpwardWithOptions)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.\"'])descend[(]", "(import|export).*[^A-Za-z0-9_]descend[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/walker[\"']", "^[[:space:]]*descend([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "spyOn[(][[:space:]]*(Walker|PosixPath)[^A-Za-z0-9_]", "import[(][[:space:]]*[\"']@effected/walker[\"']"]
exclude: ["*.md"]
---

- `@effected/walker` exports eight namespaces, one per module, from the root and from the subpaths of the same names: `Confine`, `ConfineByRegion`, `Descend`, `DescendSync`, `Expand`, `PosixPath`, `SyncPort` and `Walker`. Check the names against the installed `.d.ts`.
- What the package walks, matches, refuses and computes is unchanged, and so are the arguments, the error classes with their messages and `_tag`s, the span names, the metric and the defect messages (`Confine.real` still dies with `Walker.confineReal:`).
- Calls such as `Walker.ascend(...)`, `Walker.findUpward(...)`, `PosixPath.relative(...)` and `PosixPath.sep` need no change. `Walker` and `PosixPath` are namespaces now, not classes, so `typeof Walker` still works and `instanceof` does not.
- Old name to new name:

| Old | New |
| --- | --- |
| `descend`, `descendEntries` | `Descend.descend`, `Descend.descendEntries` |
| `DescendOptions`, `DescendRecordOptions`, `DescendResult`, `DescendEntry`, `DescendEntriesResult` | `Descend.Options`, `.RecordOptions`, `.Result`, `.Entry`, `.EntriesResult` |
| `DescendError`, `UnreadableDirectory`, `SkippedLink` | the same names, in `Descend` |
| `descendSync`, `descendEntriesSync` | `DescendSync.descendSync`, `DescendSync.descendEntriesSync` |
| `DescendSyncOptions`, `DescendSyncRecordOptions` | `DescendSync.Options`, `DescendSync.RecordOptions` |
| `WalkerSyncFileSystem`, `WalkerSyncPath`, `WalkerSyncStats`, `WalkerSyncOps` | `SyncPort.FileSystem`, `SyncPort.Path`, `SyncPort.Stats`, `SyncPort.Ops` |
| `compileAndExpand`, `GlobExpansionError` | the same names, in `Expand` |
| `CompileAndExpandOptions` | `Expand.Options` |
| `confineRelative`, `confineRelativeResult` | `Confine.relative`, `Confine.relativeResult` |
| `confineReal`, `confineRealSync` | `Confine.real`, `Confine.realSync` |
| `relativeWithin`, `relativeWithinSync`, `RelativeWithinOptions`, `PathEscapeError`, `PathEscapeReason` | the same names, in `Confine` |
| `ConfineOptions` | `Confine.Options` |
| `confineByRegion`, `confineByRegionSync` | `ConfineByRegion.confine`, `ConfineByRegion.confineSync` |
| `RegionPath`, `RegionEscapeError`, `RegionEscapeReason` | the same names, in `ConfineByRegion` |
| `ConfineByRegionOptions`, `ConfineRegion` | `ConfineByRegion.Options`, `ConfineByRegion.Region` |
| `AscendOptions`, `AscendSyncOptions`, `AscendWithinSyncOptions`, `AscendToMarkerOptions`, `AscendToMarkerSyncOptions` | the same names, in `Walker` |
| `UpwardMatches`, `UpwardAccepted`, `UpwardAcceptCache`, `FindUpwardSyncWithOptions`, `FindUpwardWithOptions` | the same names, in `Walker` |

- The `./node-sync` entry has an entry of its own, 0252.
- No pattern finds an old name under an import alias, a name in a file that holds only a namespace import (`W.descend`), or `instanceof Walker`. The typecheck reports each.
- The patterns also match correct code: a member imported by name from its subpath, such as `import { descend } from "@effected/walker/Descend"`, a word in a comment, and a name of your own or of another package. Leave such a hit. The last pattern finds a dynamic `import()` of the root: what it destructures is now a namespace.
- A package that inlines these declarations with `bundledPackages` in its `effected.toml` has to cover the subpaths. An entry without a glob matches only the specifier it spells, and a declaration now imports `@effected/walker/Descend`, so `"@effected/walker"` alone leaves that import external, and the build still passes. Name each subpath your declarations import, or write `"@effected/walker/*"` beside `"@effected/walker"`. Find the entries with `git grep -n "bundledPackages" -- "*.toml"`.
- `Effect.catchTag("DescendError", ...)`, `"PathEscapeError"` and every other tag need no change.
- No other package of the kit exports these names, so a consumer holds them through `@effected/walker` alone.
- A test that replaces `Walker.findUpward`, `PosixPath.relative` or another of these functions with `vi.spyOn` no longer works on a module. Use `vi.mock("@effected/walker/Walker", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use. `@effected/walker/PosixPath` loads no filesystem walk and no `@effected/glob`.
