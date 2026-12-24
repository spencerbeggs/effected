/**
 * Structured command running and CLI tool discovery over Effect core's
 * `ChildProcessSpawner` contract.
 *
 * @remarks
 * This package owns no subprocess vocabulary and no spawner backend. Commands
 * are core `ChildProcess.Command` values, built with core's own constructors
 * and combinators; the spawner arrives through the `R` channel and the
 * application provides a platform layer once at the edge. What this package
 * adds is the *outcome* (collected output, typed failure), the *policy*
 * (timeout, redaction, transience) and the *tool* (discovery, version, source).
 *
 * @example
 * ```ts
 * import { LocalExec, Run, Tool, ToolDiscovery } from "@effected/commands";
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { Effect, Layer } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const discovery = yield* ToolDiscovery;
 *   const biome = yield* discovery.resolve(Tool.named("biome"));
 *   return yield* Run.text(biome.command("check", "."));
 * });
 *
 * const AppLayer = ToolDiscovery.layer.pipe(
 *   Layer.provide(LocalExec.layerFor("pnpm", { directory: "/repo" })),
 *   Layer.provide(NodeServices.layer),
 * );
 *
 * const runnable = program.pipe(Effect.provide(AppLayer));
 * ```
 *
 * @packageDocumentation
 */

export type { ExecutableLookupOptions } from "./ExecutableLookup.js";
export {
	ExecutableLookup,
	ExecutableLookupError,
	ExecutableSearch,
	FoundExecutable,
	RefusedExecutable,
} from "./ExecutableLookup.js";
export type { LauncherPrefixes, LocalExecShape, ParsedInvocation } from "./LocalExec.js";
export { ExecContext, ExecKind, Launcher, LocalExec, LocalExecError } from "./LocalExec.js";
export type { ModuleImportOptions } from "./ModuleImport.js";
export { ModuleImport, ModuleImportBudgetError, ModuleImportError } from "./ModuleImport.js";
export { OutputVeil } from "./OutputVeil.js";
export type { PrebuiltBinarySpec, PrebuiltHost, PrebuiltTarget } from "./PrebuiltBinary.js";
export { PrebuiltBinary, PrebuiltBinaryError, PrebuiltBinaryReason, ResolvedPrebuilt } from "./PrebuiltBinary.js";
export { REDACTED, Redaction, SECRET_FLAGS } from "./Redaction.js";
export { Retry, TRANSIENT_PATTERNS } from "./Retry.js";
export type {
	CommandFailedErrorOf,
	CommandOutputErrorOf,
	RunCollectError,
	RunDetachSettledError,
	RunDetachSettledOptions,
	RunJsonError,
	RunJsonLineError,
	RunOptions,
	RunSpawnError,
	RunStreamError,
	RunStreamOptions,
	RunTextError,
} from "./Run.js";
export {
	CommandFailedError,
	CommandOutput,
	CommandOutputError,
	DEFAULT_KILL_GRACE,
	DEFAULT_MAX_OUTPUT_BYTES,
	Run,
} from "./Run.js";
export type {
	ProcessLivenessShape,
	RunOnceCommand,
	RunOnceCommandHost,
	RunOnceFileSystem,
	RunOnceOptions,
	RunOnceOutcome,
	RunOnceSyncHost,
	SyncRun,
	SyncRunResult,
} from "./RunOnce.js";
export { ProcessLiveness, RunOnce } from "./RunOnce.js";
export type { ScriptChunk, ScriptResult, SpawnRecord, SpawnScript } from "./ScriptedSpawner.js";
export { ScriptedSpawner } from "./ScriptedSpawner.js";
export {
	MismatchPolicy,
	Tool,
	ToolPreference,
	ToolSource,
	VersionFlag,
	VersionJson,
	VersionNone,
	VersionProbe,
} from "./Tool.js";
export type { ToolDiscoveryShape, ToolResolutionFailure } from "./ToolDiscovery.js";
export {
	ResolvedSource,
	ResolvedTool,
	ToolDiscovery,
	ToolNotFoundError,
	ToolRefusedError,
	ToolVersionMismatchError,
} from "./ToolDiscovery.js";
export type {
	SyncSpawn,
	SyncSpawnResult,
	ToolDiscoverySync,
	ToolDiscoverySyncOptions,
	ToolSyncResolutionFailure,
} from "./ToolDiscoverySync.js";
export { makeToolDiscoverySync } from "./ToolDiscoverySync.js";
