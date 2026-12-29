// `effected schema validate`: does THIS payload conform to the published document it names? The engine answers; this
// reports it with where each finding sits, and maps the answer to an exit code. It never draws: `Started` here carries
// the config's schema names, none of which is what is being validated.

import { CliRuntime } from "@effected/cli-kit";
import type {
	MissingSchemaRefError,
	PayloadError,
	SchemaResolutionError,
	SchemastoreConfigLoadError,
	VersionMismatchError,
} from "@effected/engine/schema";
import { SchemaValidate, ValidateReport } from "@effected/engine/schema";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import { Argument, Command, Flag } from "effect/cli";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { fromValidate } from "../../render/from/validate.js";
import type { CommandServices, ConflictingLevelError, NoInput } from "../output.js";
import { emit, quietFlag, resolveOutput, verboseFlag } from "../output.js";
import type { NoConfigError, SchemaRunError } from "./errors.js";
import { ValidationFailedError } from "./errors.js";
import type { SchemaCommandDeps } from "./execute.js";
import { configFailures, schemaFailures, warnVersionMismatch } from "./execute.js";
import { configArgument, formatFlag, ignoreVersionMismatchFlag } from "./flags.js";

/**
 * What `effected schema validate` fails with: a payload that does not conform, a config that is missing or will not
 * load, a payload or a schema reference that cannot be read or resolved, and a file or a validator that failed the run.
 *
 * @public
 */
export type SchemaValidateError =
	| ValidationFailedError
	| NoConfigError
	| SchemastoreConfigLoadError
	| ConflictingLevelError
	| VersionMismatchError
	| PayloadError
	| SchemaResolutionError
	| MissingSchemaRefError
	| SchemaRunError;

/** The parsed flags and arguments of `validate`. */
export interface ValidateInput {
	readonly payload: string;
	readonly schema: Option.Option<string>;
	readonly config: Option.Option<string>;
	readonly format: Option.Option<"human" | "json">;
	readonly quiet: boolean;
	readonly verbose: boolean;
	readonly ignoreVersionMismatch: boolean;
}

/** Run one `validate`. */
export const runValidate = Effect.fn("effected.cli.SchemaValidate.runValidate")(function* (
	input: ValidateInput,
	deps: SchemaCommandDeps,
): Effect.fn.Return<void, SchemaValidateError, CommandServices> {
	const output = yield* resolveOutput(input);
	const report = yield* SchemaValidate.run(
		{
			payload: input.payload,
			versionMismatch: input.ignoreVersionMismatch ? "warn" : "fail",
			...(Option.isSome(input.config) ? { config: input.config.value } : {}),
			...(Option.isSome(input.schema) ? { schema: input.schema.value } : {}),
		},
		{
			...deps,
			onProgress: (event) =>
				event._tag === "Started" && event.versionMismatch !== undefined
					? warnVersionMismatch(event.versionMismatch)
					: Effect.void,
		},
	).pipe(
		Effect.catchTags({
			...configFailures("validate payload.json lib/schemastore.config.ts", input.config),
			VersionMismatchError: (error) => Effect.fail(CliRuntime.reported(error, 2)),
			PayloadError: (error) => Effect.fail(CliRuntime.reported(error, 2)),
			SchemaResolutionError: (error) => Effect.fail(CliRuntime.reported(error, 2)),
			MissingSchemaRefError: (error) => Effect.fail(CliRuntime.reported(error, 64)),
			InstanceValidatorError: schemaFailures.InstanceValidatorError,
			PlatformError: schemaFailures.PlatformError,
		}),
	);
	// A validation is not a build: it writes no step summary.
	yield* emit(fromValidate(report, { cwd: deps.cwd }), output, {
		...(output.format === "json" ? { json: JSON.stringify(Schema.encodeSync(ValidateReport.Json)(report)) } : {}),
		summary: false,
	});
	if (!report.valid) {
		return yield* Effect.fail(
			CliRuntime.reported(
				new ValidationFailedError({ count: report.findings.length, payload: report.payload, schema: report.$ref }),
				1,
			),
		);
	}
}, SpanSeal.seal);

/**
 * `effected schema validate`: check a payload against a published schema document, named by `--schema` or the payload's
 * `$schema`: a file path, or an identity the config derives. No network is involved.
 */
export const makeValidateCommand = (
	deps: SchemaCommandDeps,
): Command.Command<"validate", ValidateInput, NoInput, SchemaValidateError, CommandServices> =>
	Command.make(
		"validate",
		{
			payload: Argument.String("payload").pipe(Argument.withDescription("Path to the JSON payload to validate")),
			schema: Flag.String("schema").pipe(
				Flag.optional,
				Flag.withDescription(
					"The document to validate against: a file path, or a $id/url a config schema derives; omitted, the payload's own $schema property",
				),
			),
			config: configArgument,
			format: formatFlag,
			quiet: quietFlag,
			verbose: verboseFlag,
			ignoreVersionMismatch: ignoreVersionMismatchFlag,
		},
		(input) => runValidate(input, deps),
	).pipe(
		Command.withDescription(
			"Validate a JSON payload against a published schema document, resolved by path or by the config's derived $id/url identities",
		),
	);
