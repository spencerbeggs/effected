---
id: "0260"
title: "commands: one namespace per module, so CommandFailedError is CommandError.CommandFailedError, yield* LocalExec is yield* LocalExec.LocalExec, and Tool.named is Tool.make"
kind: breaking
shows: typed
applies:
  "@effected/commands": ">=0.32.0"
detect: ["(^|[^A-Za-z0-9_.\"'])(ExecutableLookupOptions|LauncherPrefixes|LocalExecShape|ParsedInvocation|ExecContext|ExecKind|LocalExecError|ModuleImportOptions|ModuleImportBudgetError|ModuleImportError|PrebuiltBinarySpec|PrebuiltHost|PrebuiltTarget|PrebuiltBinaryError|PrebuiltBinaryReason|ResolvedPrebuilt|SECRET_FLAGS|TRANSIENT_PATTERNS|CommandFailedErrorOf|CommandOutputErrorOf|RunCollectError|RunDetachSettledError|RunDetachSettledOptions|RunJsonError|RunJsonLineError|RunSpawnError|RunStreamError|RunStreamOptions|RunTextError|CommandOutputError|CommandFailedError|DEFAULT_KILL_GRACE)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.\"'])(ExecutableLookupError|ExecutableSearch|FoundExecutable|RefusedExecutable|ProcessLiveness|ProcessLivenessShape|RunOnceCommand|RunOnceCommandHost|RunOnceFileSystem|RunOnceOptions|RunOnceOutcome|RunOnceSyncHost|SyncRun|SyncRunResult|MismatchPolicy|ToolPreference|ToolSource|VersionFlag|VersionJson|VersionNone|VersionProbe|ToolDiscoveryShape|ToolResolutionFailure|ResolvedSource|ResolvedTool|ToolNotFoundError|ToolRefusedError|ToolVersionMismatchError|SyncSpawn|SyncSpawnResult|ToolDiscoverySyncOptions|ToolSyncResolutionFailure|makeToolDiscoverySync)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.\"'])(CommandOutput|RunOptions|Launcher|DEFAULT_MAX_OUTPUT_BYTES)([^A-Za-z0-9_]|$)", "(^|[{,( \t])REDACTED([,;)} ]|$)", "(^|[^A-Za-z0-9_])(Tool\\.named|LocalExec\\.(layerNone|layerFor|layerContext|contextFor)|Run\\.(DEFAULT_MAX_OUTPUT_BYTES|DEFAULT_KILL_GRACE|REDACTED)|Redaction\\.SECRET_FLAGS|Retry\\.TRANSIENT_PATTERNS|ModuleImport\\.defaultMax(Versions|Modules))([^A-Za-z0-9_]|$)", "(yield[*][[:space:]]*|[(|<:&=][[:space:]]*)(LocalExec|ToolDiscovery|ToolDiscoverySync|Tool)([^A-Za-z0-9_.\"'/]|$)", ",[[:space:]]*(LocalExec|ToolDiscovery|ToolDiscoverySync|Tool)[[:space:]]*[|>)]", "spyOn[(][[:space:]]*(Run|Redaction|Retry|OutputVeil|RunOnce|PrebuiltBinary|ExecutableLookup|ModuleImport|LocalExec|ToolDiscovery|Tool)[^A-Za-z0-9_]", "import[(][[:space:]]*[\"']@effected/commands[\"']"]
exclude: ["*.md"]
---

- `@effected/commands` exports thirteen namespaces, one per module, from the root and from the subpaths of the same names: `CommandError`, `ExecutableLookup`, `LocalExec`, `ModuleImport`, `OutputVeil`, `PrebuiltBinary`, `Redaction`, `Retry`, `Run`, `RunOnce`, `Tool`, `ToolDiscovery` and `ToolDiscoverySync`. Check the names against the installed `.d.ts`.
- What the package runs, captures, redacts, retries and resolves is unchanged. So are the arguments, the error classes with their messages and `_tag`s, the service keys, the span names and the metrics.
- `Run.text(...)`, `Run.collect(...)`, `Redaction.apply(...)`, `Retry.transient()`, `OutputVeil.veil`, `RunOnce.run(...)`, `PrebuiltBinary.resolveSync(...)`, `ExecutableLookup.find(...)`, `LocalExec.parse(...)`, `ToolDiscovery.layer` and the other members the table does not name need no change.
- Old name to new name:

| Old | New |
| --- | --- |
| `CommandFailedError`, `CommandOutputError`, `CommandFailedErrorOf`, `CommandOutputErrorOf` | the same names, in `CommandError` |
| `CommandFailedError.nonZero`, `.spawn`, `.signaled`, `.timedOut` | `CommandError.nonZero`, `.spawn`, `.signaled`, `.timedOut` |
| `CommandOutput` | `Run.CommandOutput` |
| `RunOptions`, `RunStreamOptions`, `RunDetachSettledOptions` | `Run.Options`, `Run.StreamOptions`, `Run.DetachSettledOptions` |
| `RunCollectError`, `RunTextError`, `RunJsonError`, `RunJsonLineError`, `RunStreamError`, `RunSpawnError`, `RunDetachSettledError` | `Run.CollectError`, `.TextError`, `.JsonError`, `.JsonLineError`, `.StreamError`, `.SpawnError`, `.DetachSettledError` |
| `DEFAULT_MAX_OUTPUT_BYTES`, `Run.DEFAULT_MAX_OUTPUT_BYTES` | `Run.MAX_OUTPUT_BYTES` |
| `DEFAULT_KILL_GRACE`, `Run.DEFAULT_KILL_GRACE` | `Run.KILL_GRACE` |
| `REDACTED`, `Run.REDACTED` | `Redaction.REDACTED` |
| `SECRET_FLAGS` and `Redaction.SECRET_FLAGS`, `TRANSIENT_PATTERNS` and `Retry.TRANSIENT_PATTERNS` | `Redaction.secretFlags`, `Retry.transientPatterns` |
| `LocalExec` as a service or a type | `LocalExec.LocalExec` |
| `LocalExecShape` | `LocalExec.Shape` |
| `ExecContext`, `ExecKind`, `Launcher`, `LauncherPrefixes`, `LocalExecError`, `ParsedInvocation` | the same names, in `LocalExec` |
| `LocalExec.layerNone`, `LocalExec.layerFor`, `LocalExec.layerContext`, `LocalExec.contextFor` | `LocalExec.layerNoop`, `LocalExec.layerFromLauncher`, `LocalExec.layerFromContext`, `LocalExec.makeExecContext` |
| `Tool` as a class or a type | `Tool.Tool` |
| `Tool.named` | `Tool.make` |
| `ToolSource`, `ToolPreference` | `Tool.Source`, `Tool.Preference` |
| `MismatchPolicy`, `VersionFlag`, `VersionJson`, `VersionNone`, `VersionProbe` | the same names, in `Tool` |
| `ToolDiscovery` as a service or a type | `ToolDiscovery.ToolDiscovery` |
| `ToolDiscoveryShape` | `ToolDiscovery.Shape` |
| `ResolvedSource`, `ResolvedTool`, `ToolNotFoundError`, `ToolRefusedError`, `ToolVersionMismatchError` | the same names, in `ToolDiscovery` |
| `ToolResolutionFailure` | `ToolDiscovery.ResolutionFailure` |
| `makeToolDiscoverySync` | `ToolDiscoverySync.make` |
| `ToolDiscoverySync` as a type, `ToolDiscoverySyncOptions` | `ToolDiscoverySync.ToolDiscoverySync`, `ToolDiscoverySync.Options` |
| `.resolve(tool)` on what `makeToolDiscoverySync` returned | `.resolveResult(tool)` |
| `SyncSpawn`, `SyncSpawnResult` | the same names, in `ToolDiscoverySync` |
| `ToolSyncResolutionFailure` | `ToolDiscoverySync.ResolutionFailure` |
| `RunOnceOptions`, `RunOnceOutcome`, `RunOnceSyncHost`, `RunOnceCommandHost`, `RunOnceCommand` | `RunOnce.Options`, `.Outcome`, `.SyncHost`, `.CommandHost`, `.Command` |
| `ProcessLiveness`, `ProcessLivenessShape`, `RunOnceFileSystem`, `SyncRun`, `SyncRunResult` | the same names, in `RunOnce` |
| `ProcessLiveness.layerFrom` | `RunOnce.layerLiveness` |
| `PrebuiltBinarySpec`, `PrebuiltBinaryReason` | `PrebuiltBinary.Spec`, `PrebuiltBinary.Reason` |
| `PrebuiltHost`, `PrebuiltTarget` | `PrebuiltBinary.Host`, `PrebuiltBinary.Target` |
| `PrebuiltBinaryError`, `ResolvedPrebuilt` | the same names, in `PrebuiltBinary` |
| `ExecutableLookupOptions` | `ExecutableLookup.Options` |
| `ExecutableLookupError`, `ExecutableSearch`, `FoundExecutable`, `RefusedExecutable` | the same names, in `ExecutableLookup` |
| `ModuleImportOptions` | `ModuleImport.Options` |
| `ModuleImportError`, `ModuleImportBudgetError` | the same names, in `ModuleImport` |
| `ModuleImport.defaultMaxVersions`, `ModuleImport.defaultMaxModules` | `ModuleImport.MAX_VERSIONS`, `ModuleImport.MAX_MODULES` |

- The Node entry has an entry of its own, 0258, and `ScriptedSpawner` has 0259.
- `yield* LocalExec` and `Layer.succeed(ToolDiscovery, ...)` name a namespace where a service belongs, and the typecheck rejects both. In a file it does not read, they fail when they run.
- No pattern finds an old name under an import alias, a name in a file that holds only a namespace import (`Commands.CommandFailedError`), or the call `.resolve(...)` of the sync facade. The typecheck reports each.
- The patterns also match correct code: a member imported by name from its subpath, such as `import { CommandFailedError } from "@effected/commands/CommandError"`, a word in a comment, and a name of your own or of another package (`Tool` of `effect/ai`, a `RunOptions` or a `REDACTED` of yours). Leave such a hit. The last pattern finds a dynamic `import()` of the root: what it destructures is now a namespace.
- A package that inlines these declarations with `bundledPackages` in its `effected.toml` has to cover the subpaths. An entry without a glob matches only the specifier it spells, and a declaration now imports `@effected/commands/Run`, so `"@effected/commands"` alone leaves that import external, and the build still passes. Name each subpath your declarations import, or write `"@effected/commands/*"` beside `"@effected/commands"`. Find the entries with `git grep -n "bundledPackages" -- "*.toml"`.
- `Effect.catchTag("CommandFailedError", ...)`, `"ToolNotFoundError"` and every other tag need no change, and an error of one is still `instanceof` its class.
- No other package of the kit exports these names. `@effected/npm`'s `PackagePublish` still requires the `LocalExec` service and `@effected/workspaces`' `localExecLayer` still provides it, under the same key: only the name you write for the service changes.
- A test that replaces `Run.text`, `Redaction.apply` or another of these functions with `vi.spyOn` no longer works on a module. Script the spawner with `ScriptedSpawner` instead, or use `vi.mock("@effected/commands/Run", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use. `@effected/commands/OutputVeil` and `@effected/commands/Redaction` load no spawner.
