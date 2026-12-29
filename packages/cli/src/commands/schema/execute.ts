// The shared body of `build` and `check`: ask the engine, draw progress when a person is watching, report, and turn the
// verdict into the exit-code contract. What the engine deliberately leaves to a front end lives here: the warnings, the
// step summary and every exit code. Process globals arrive through `SchemaCommandDeps`, so nothing here reads them.

import { CliRuntime, Fmt } from "@effected/cli-kit";
import type {
	CatalogDirError,
	ConfigNotFoundError,
	ConflictingFlagsError,
	FrozenVersionIdMismatchError,
	FrozenVersionMissingError,
	SchemaProgress,
	SchemaRunDeps,
	SchemaRunResult,
	VersionMismatch,
	VersionMismatchError,
} from "@effected/engine/schema";
import { ConfigLoader, Report, SchemaRun, SchemastoreConfigLoadError } from "@effected/engine/schema";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { fromSchemaRun, initialSchema, reduceSchema } from "../../render/from/schema.js";
import { runLive } from "../live.js";
import type { CommandServices, ConflictingLevelError } from "../output.js";
import { emit, resolveOutput } from "../output.js";
import {
	CatalogMergeError,
	DriftError,
	GateError,
	NoConfigError,
	SchemaConfigError,
	SchemaRunError,
	StaleError,
} from "./errors.js";

/**
 * What `effected schema` is given by the process boundary, and the test seams: the engine's dependencies, less the
 * progress callback the command supplies itself. `main` reads `cwd`, and nothing else reads the process.
 *
 * @public
 */
export type SchemaCommandDeps = Omit<SchemaRunDeps, "onProgress">;

/**
 * What `effected schema build` and `check` fail with: the verdicts, a config that is missing or will not load, the
 * refusals, a schema that cannot become a document, and a file or an engine that failed the run.
 *
 * @public
 */
export type SchemaExecuteError =
	| GateError
	| DriftError
	| StaleError
	| CatalogMergeError
	| NoConfigError
	| SchemastoreConfigLoadError
	| ConflictingLevelError
	| ConflictingFlagsError
	| VersionMismatchError
	| FrozenVersionMissingError
	| FrozenVersionIdMismatchError
	| CatalogDirError
	| SchemaConfigError
	| SchemaRunError;

/** The parsed flags and argument of `build` and `check`. */
export interface ExecuteInput {
	readonly config: Option.Option<string>;
	readonly drift: Option.Option<"open" | "semantic" | "strict">;
	readonly allow: ReadonlyArray<"annotations" | "contract">;
	readonly onDrift: Option.Option<"error" | "warn">;
	readonly force: boolean;
	readonly format: Option.Option<"human" | "json">;
	readonly quiet: boolean;
	readonly verbose: boolean;
	readonly ignoreVersionMismatch: boolean;
}

/** Warned before the walk, because an error from the walk does not carry the mismatch. */
export const warnVersionMismatch = (mismatch: VersionMismatch): Effect.Effect<void> =>
	Effect.logWarning(`VERSION MISMATCH IGNORED (--ignore-version-mismatch): ${mismatch.message}`);

/** A missing config, with the way out; a load failure's first line, with the rest (a stack) kept at debug. */
export const configFailures = (usage: string, config: Option.Option<string>) => ({
	ConfigNotFoundError: (error: ConfigNotFoundError) =>
		Effect.fail(
			CliRuntime.reported(
				new NoConfigError({
					names: ConfigLoader.CONFIG_NAMES,
					searched: error.searched,
					explicit: Option.isSome(config),
					usage,
				}),
				2,
			),
		),
	SchemastoreConfigLoadError: (error: SchemastoreConfigLoadError) =>
		Effect.gen(function* () {
			const [first = "", ...rest] = error.reason.split("\n");
			if (rest.length > 0) yield* Effect.logDebug("the schemastore config failed to load", Cause.fail(error));
			return yield* Effect.fail(
				CliRuntime.reported(new SchemastoreConfigLoadError({ path: error.path, reason: first }), 2),
			);
		}),
});

const unusable = (error: Error) =>
	Effect.fail(CliRuntime.reported(new SchemaConfigError({ message: Fmt.errorText(error) }), 2));
const infrastructure = (error: Error) =>
	Effect.fail(CliRuntime.reported(new SchemaRunError({ message: Fmt.errorText(error) }), 3));

/** The library's own failures, by whether the schema is at fault or the machine is. */
export const schemaFailures = {
	SchemaConversionError: unusable,
	UndeclaredAnnotationKeyError: unusable,
	NonJsonValueError: unusable,
	JsonDepthExceededError: unusable,
	SchemaValidatorError: infrastructure,
	InstanceValidatorError: infrastructure,
	SchemaFileReadError: infrastructure,
	SchemaFileWriteError: infrastructure,
	PlatformError: infrastructure,
};

// `build` and `check` validate no payload, so the instance engine is not theirs to fail.
const { InstanceValidatorError: _instance, ...runFailures } = schemaFailures;

const failOnVerdict = (result: SchemaRunResult) => {
	const { report, verdict } = result;
	const merged = report.catalog?.merged;
	switch (verdict) {
		case "ok":
			return Effect.void;
		case "gate-failed": {
			const count = report.schemas.filter((schema) => schema.outcome === "gate-failed").length;
			return Effect.fail(CliRuntime.reported(new GateError({ count }), 1));
		}
		case "drift": {
			const drifted = report.schemas
				.filter((schema) => schema.verdict === "drift")
				.map((schema) => ({
					$id: schema.$id,
					change: schema.change,
					action: schema.action,
					...(schema.version !== undefined ? { version: schema.version } : {}),
					...(schema.nextVersion !== undefined ? { nextVersion: schema.nextVersion } : {}),
				}));
			return Effect.fail(CliRuntime.reported(new DriftError({ drifted }), 1));
		}
		case "catalog-blocked":
			return Effect.fail(
				CliRuntime.reported(
					new CatalogMergeError({
						path: merged?.path ?? "",
						conflicts: merged?.conflicts ?? [],
						invalid: merged?.invalid ?? [],
					}),
					1,
				),
			);
		case "stale": {
			const catalogFiles = [report.catalog?.slice?.outcome, merged?.outcome];
			const orphaned = catalogFiles.filter((outcome) => outcome === "orphaned").length + (report.orphaned?.length ?? 0);
			const count =
				report.schemas.filter((schema) => schema.outcome === "would-write").length +
				catalogFiles.filter((outcome) => outcome === "would-write").length +
				orphaned;
			return Effect.fail(CliRuntime.reported(new StaleError({ count, ...(orphaned > 0 ? { orphaned } : {}) }), 1));
		}
	}
};

/**
 * Run one `build` or `check`.
 *
 * @remarks
 * The live view is for a person watching a terminal, at any level but quiet, which is what the resolved output's
 * `live` says. That module, and Ink and React with it, is imported only then: an agent, CI or piped run never loads
 * them. The report is emitted first and the failure follows, so a run that
 * fails has still said why.
 */
export const execute = Effect.fn("effected.cli.SchemaExecute.execute")(function* (
	mode: "build" | "check",
	input: ExecuteInput,
	deps: SchemaCommandDeps,
): Effect.fn.Return<void, SchemaExecuteError, CommandServices> {
	const output = yield* resolveOutput(input);
	const started = yield* DateTime.now;

	const announce = (event: SchemaProgress): Effect.Effect<void> =>
		Effect.gen(function* () {
			if (event._tag !== "Started") return;
			if (input.force) {
				yield* Effect.logWarning(
					`--force: every change writes this run; a hosted document ${mode === "check" ? "would be" : "may be"} rewritten in place, which breaks every consumer pinned to its URL.`,
				);
			}
			if (event.versionMismatch !== undefined) yield* warnVersionMismatch(event.versionMismatch);
		});

	const walk = (onProgress: (event: SchemaProgress) => Effect.Effect<void>) =>
		SchemaRun.run(
			{
				mode,
				force: input.force,
				versionMismatch: input.ignoreVersionMismatch ? "warn" : "fail",
				...(Option.isSome(input.config) ? { config: input.config.value } : {}),
				...(Option.isSome(input.drift) ? { drift: input.drift.value } : {}),
				...(input.allow.length > 0 ? { allow: input.allow } : {}),
				...(Option.isSome(input.onDrift) ? { onDrift: input.onDrift.value } : {}),
			},
			{ ...deps, onProgress: (event) => Effect.andThen(announce(event), onProgress(event)) },
		);

	const startedAt = DateTime.formatIso(started);
	const result = yield* runLive(output.live, {
		// The config's path is known only once it has loaded, so the header names what was asked for until `Started`.
		initial: initialSchema(
			mode,
			Option.getOrElse(input.config, () => ""),
			deps.cwd,
		),
		reduce: (view, event: SchemaProgress) => reduceSchema(view, event, deps.cwd),
		walk,
		settle: (answer) => fromSchemaRun(answer, { cwd: deps.cwd, startedAt }),
	}).pipe(
		Effect.catchTags({
			...configFailures(`${mode} lib/schemastore.config.ts`, input.config),
			ConflictingFlagsError: (error) => Effect.fail(CliRuntime.reported(error, 64)),
			VersionMismatchError: (error) => Effect.fail(CliRuntime.reported(error, 2)),
			FrozenVersionMissingError: (error) => Effect.fail(CliRuntime.reported(error, 1)),
			FrozenVersionIdMismatchError: (error) => Effect.fail(CliRuntime.reported(error, 1)),
			// A config problem, like a load failure.
			CatalogDirError: (error) => Effect.fail(CliRuntime.reported(error, 2)),
			...runFailures,
		}),
	);

	const wallMs = DateTime.toEpochMillis(yield* DateTime.now) - DateTime.toEpochMillis(started);
	// The summary is written by `emit`, here and not in the engine: a read-only `schema_check` over MCP inside an
	// Actions step must not write it.
	yield* emit(fromSchemaRun({ ...result, wallMs }, { cwd: deps.cwd, startedAt }), output, {
		...(output.format === "json" ? { json: Report.json(result.report, result.versionMismatch) } : {}),
		rows: !output.live,
	});
	yield* failOnVerdict(result);
}, SpanSeal.seal);
