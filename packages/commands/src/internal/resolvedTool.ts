// The evidence half of tool discovery that builds public classes, shared by `ToolDiscovery` and `ToolDiscoverySync`:
// the cache key, and a tool's policy applied to its evidence. `ToolDiscovery` publishes the classes.

import { ChildProcess } from "effect/process";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { ExecContext } from "../LocalExec.js";
import type { Tool } from "../Tool.js";
import { VersionProbe } from "../Tool.js";
import type { Evidence } from "./toolResolution.js";
import { decideResolution } from "./toolResolution.js";

/**
 * Where a tool was resolved from.
 *
 * @public
 */
export const ResolvedSource = Schema.Literals(["global", "local"]);

/**
 * The decoded type of {@link (ResolvedSource:variable)}.
 *
 * @public
 */
export type ResolvedSource = typeof ResolvedSource.Type;

/**
 * A tool that was found, with everything discovery learned about it.
 *
 * @public
 */
export class ResolvedTool extends Schema.Class<ResolvedTool>("ResolvedTool")({
	/** The executable name. */
	name: Schema.String,
	/** Which copy this resolution selected. */
	source: ResolvedSource,
	/** The selected copy's version, when one could be read. */
	version: Schema.Option(Schema.String),
	/** The global copy's version, when it exists and reports one. */
	globalVersion: Schema.Option(Schema.String),
	/** The project-local copy's version, when it exists and reports one. */
	localVersion: Schema.Option(Schema.String),
	/** Whether the two copies reported different versions. */
	mismatch: Schema.Boolean,
	/** The project-local execution context, when {@link ToolDiscovery.ResolvedTool.source} is `"local"`. */
	context: Schema.optionalKey(ExecContext),
}) {
	/**
	 * A core `Command` that runs this tool — bare for a global resolution,
	 * launcher-prefixed and directory-scoped for a local one.
	 *
	 * @remarks
	 * Returns core's own `ChildProcess.Command`, not a wrapper: hand it to
	 * {@link Run} or to core's spawner directly, and compose it with core's
	 * combinators.
	 *
	 * **A local command runs in the discovery root.** Its cwd is the
	 * `ExecContext`'s `directory`, the root that discovery resolved, so running
	 * it for another directory (a sibling worktree, a request's own cwd)
	 * silently uses this root's launcher and `node_modules`. To run elsewhere,
	 * build the command for that directory with `LocalExec.command` and its
	 * `cwd` option, or resolve the tool against a discovery for that root;
	 * `ChildProcess.setCwd` over this command moves the launcher too, which
	 * then resolves whatever copy that directory has.
	 *
	 * @example
	 * ```ts
	 * const biome = yield* discovery.resolve(Tool.make("biome"));
	 * yield* Run.text(biome.command("check", "."));
	 * ```
	 */
	command(...args: ReadonlyArray<string>): ChildProcess.Command {
		const bare = ChildProcess.make(this.name, args);
		return this.source === "local" && this.context !== undefined ? this.context.apply(bare) : bare;
	}

	/**
	 * The argv that runs this tool, as plain strings — bare for a global
	 * resolution, launcher-prefixed for a local one.
	 *
	 * @remarks
	 * For a caller that hands a command line to another runner rather than
	 * spawning it here: a lint-staged task, a generated script. The launcher's
	 * working directory is NOT in the argv — a local resolution's
	 * `context.directory` says where it must run, and a runner that starts
	 * elsewhere must honour it. Prefer {@link ToolDiscovery.ResolvedTool.command} whenever
	 * this package or core's spawner runs the process.
	 *
	 * @example
	 * ```ts
	 * resolved.argv("check", "--write").join(" "); // "pnpm exec biome check --write"
	 * ```
	 */
	argv(...args: ReadonlyArray<string>): ReadonlyArray<string> {
		const prefix = this.source === "local" && this.context !== undefined ? this.context.prefix : [];
		return [...prefix, this.name, ...args];
	}
}

/**
 * A tool could not be found where it was required.
 *
 * @public
 */
export class ToolNotFoundError extends Schema.TaggedError<ToolNotFoundError>()("ToolNotFoundError", {
	/** The tool that was looked for. */
	tool: Schema.String,
	/** The locations its `source` requirement demanded. */
	searched: Schema.Array(ResolvedSource),
}) {
	override get message(): string {
		return `Tool not found: ${this.tool} (required ${this.searched.join(" and ")})`;
	}
}

/**
 * The global and project-local copies disagree, and the tool's policy is
 * `"fail"`.
 *
 * @public
 */
export class ToolVersionMismatchError extends Schema.TaggedError<ToolVersionMismatchError>()(
	"ToolVersionMismatchError",
	{
		/** The tool. */
		tool: Schema.String,
		/** The global copy's version. */
		globalVersion: Schema.String,
		/** The project-local copy's version. */
		localVersion: Schema.String,
	},
) {
	override get message(): string {
		return `Version mismatch for ${this.tool}: global ${this.globalVersion} vs local ${this.localVersion}`;
	}
}

/**
 * The cache key: everything the probe outcome depends on, and nothing else.
 *
 * @remarks
 * A `Schema.Class` rather than a string because the cache's `MutableHashMap`
 * keys on `Equal`/`Hash`, which schema classes implement structurally — so the
 * key can carry the probe itself instead of an encoded rendering of it, and the
 * lookup needs no side table. Policy fields are deliberately absent: they are
 * applied to the evidence per call.
 */
export class EvidenceKey extends Schema.Class<EvidenceKey>("EvidenceKey")({
	name: Schema.String,
	probe: VersionProbe,
}) {}

/**
 * Applies a tool's policy to its evidence, building the public result.
 *
 * @remarks
 * Shared with `ToolDiscoverySync.make`, so the Effect service and the sync
 * facade answer identically from identical evidence. The refusal is NOT here:
 * it must happen before any evidence is gathered.
 */
export const resolveFromEvidence = (
	tool: Tool,
	evidence: Evidence,
): Result.Result<ResolvedTool, ToolNotFoundError | ToolVersionMismatchError> => {
	const decision = decideResolution(tool, evidence);
	switch (decision._tag) {
		case "NotFound":
			return Result.fail(new ToolNotFoundError({ tool: tool.name, searched: decision.searched }));
		case "Mismatch":
			return Result.fail(
				new ToolVersionMismatchError({
					tool: tool.name,
					globalVersion: decision.globalVersion,
					localVersion: decision.localVersion,
				}),
			);
		case "Resolved":
			return Result.succeed(
				ResolvedTool.make({
					name: tool.name,
					source: decision.source,
					version: decision.version,
					globalVersion: evidence.global.version,
					localVersion: evidence.local.version,
					mismatch: decision.mismatch,
					...(decision.context === undefined ? {} : { context: decision.context }),
				}),
			);
	}
};
