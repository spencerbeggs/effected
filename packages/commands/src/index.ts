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
 *   const discovery = yield* ToolDiscovery.ToolDiscovery;
 *   const biome = yield* discovery.resolve(Tool.make("biome"));
 *   return yield* Run.text(biome.command("check", "."));
 * });
 *
 * const AppLayer = ToolDiscovery.layer.pipe(
 *   Layer.provide(LocalExec.layerFromLauncher("pnpm", { directory: "/repo" })),
 *   Layer.provide(NodeServices.layer),
 * );
 *
 * const runnable = program.pipe(Effect.provide(AppLayer));
 * ```
 *
 * @packageDocumentation
 */

/** The two ways a command can fail, with the functions that build the first. */
export * as CommandError from "./CommandError.js";
/** The executable `PATH` names, found by reading the filesystem and never by running it. */
export * as ExecutableLookup from "./ExecutableLookup.js";
/** How to run a project-local binary here: the launcher prefixes, and the contract tool discovery asks. */
export * as LocalExec from "./LocalExec.js";
/** Successive versions of one module file imported into a running process, up to a cap. */
export * as ModuleImport from "./ModuleImport.js";
/** What keeps a child's output out of a span that encloses a run. */
export * as OutputVeil from "./OutputVeil.js";
/** The platform-specific binary that an `optionalDependencies` fan-out ships. */
export * as PrebuiltBinary from "./PrebuiltBinary.js";
/** Secret scrubbing for command arguments and captured output. */
export * as Redaction from "./Redaction.js";
/** Which command failures are worth another attempt, and a policy for `Effect.retry` built on it. */
export * as Retry from "./Retry.js";
/** Structured running of core `ChildProcess.Command` values, with a typed result. */
export * as Run from "./Run.js";
/** A piece of work done once across concurrent processes. */
export * as RunOnce from "./RunOnce.js";
/** The description of a CLI tool: its name, how to ask its version, and which copy to use. */
export * as Tool from "./Tool.js";
/** The service that resolves a tool, globally or through the project's launcher. */
export * as ToolDiscovery from "./ToolDiscovery.js";
/** Tool discovery for a caller with no Effect runtime, over a spawn the caller supplies. */
export * as ToolDiscoverySync from "./ToolDiscoverySync.js";
