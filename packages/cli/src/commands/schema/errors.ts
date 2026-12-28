// The verdicts `effected schema` turns into exit codes. The engine answers a failing gate, refused drift, a blocked
// catalog or a stale tree as data, because the MCP returns them as data; here they become failures, after the report
// has been emitted.

import * as Schema from "effect/Schema";

const DriftedSchema = Schema.Struct({
	$id: Schema.String,
	change: Schema.Literals(["none", "created", "annotations", "contract"]),
	/** What its rules call for: a version bump, or a refusal. */
	action: Schema.Literals(["write", "bump", "refuse"]),
	version: Schema.optionalKey(Schema.String),
	nextVersion: Schema.optionalKey(Schema.String),
});

/**
 * A schema's change is refused by its rules under `onDrift: "error"`, so nothing was written. Exit `1`. Each line says
 * what its rules call for: a version bump, with the label to move to, or a refusal.
 *
 * @public
 */
export class DriftError extends Schema.TaggedError<DriftError>()("DriftError", {
	drifted: Schema.Array(DriftedSchema),
}) {
	get count(): number {
		return this.drifted.length;
	}
	override get message(): string {
		const lines = this.drifted.map((s) =>
			s.action === "bump"
				? `  ${s.$id}: ${s.change}${s.version !== undefined ? ` at ${s.version}` : ""} needs a version bump${s.nextVersion !== undefined ? ` → suggest ${s.nextVersion}` : ""}`
				: `  ${s.$id}: ${s.change} is refused by its rules`,
		);
		const remedies = [
			...(this.drifted.some((s) => s.action === "bump") ? ["bump the versions marked above in the config"] : []),
			"change the schema's drift rules",
			"re-run with --allow=<kind> or --force to write anyway",
		];
		return `${this.count} schema(s) changed in a way their rules do not let write; nothing was written.\n${lines.join("\n")}\nTo go on: ${remedies.join(", or ")}.`;
	}
}

/**
 * A schema failed the lint/validation gate, so nothing was written. Exit `1`.
 *
 * @public
 */
export class GateError extends Schema.TaggedError<GateError>()("GateError", { count: Schema.Number }) {
	override get message(): string {
		return `${this.count} schema(s) failed the lint/validation gate; nothing was written.`;
	}
}

/**
 * The merged catalog could not be assembled: a catalog URL or entry name is advertised more than once across the
 * slices, or a slice is not a catalog entry array. Nothing is merged silently, so the merged catalog was left as it
 * is. Exit `1` under both `build` and `check`: only an edit to the slices or the configs clears it.
 *
 * @public
 */
export class CatalogMergeError extends Schema.TaggedError<CatalogMergeError>()("CatalogMergeError", {
	path: Schema.String,
	conflicts: Schema.Array(
		Schema.Union([
			Schema.Struct({ kind: Schema.Literal("url"), url: Schema.String, slices: Schema.Array(Schema.String) }),
			Schema.Struct({ kind: Schema.Literal("name"), name: Schema.String, slices: Schema.Array(Schema.String) }),
		]),
	),
	invalid: Schema.Array(Schema.Struct({ path: Schema.String, reason: Schema.String })),
}) {
	override get message(): string {
		const lines = [
			...this.conflicts.map(
				(conflict) =>
					`  ${conflict.kind === "url" ? `url ${conflict.url}` : `name ${conflict.name}`} is advertised by ${conflict.slices.join(", ")}`,
			),
			...this.invalid.map(({ path, reason }) => `  ${path} is invalid: ${reason}`),
		];
		return `The merged catalog ${this.path} was not written.\n${lines.join("\n")}\nGive each catalog URL and name to exactly one config, and fix or delete every invalid slice.`;
	}
}

/**
 * `check` found committed documents that differ from what the config generates, or outputs nothing claims, which
 * `build` never deletes. `check` is the CI drift gate, so a stale tree fails it. Exit `1`. `count` is every finding;
 * `orphaned` the part of it a build cannot clear, so the message names both remedies.
 *
 * @public
 */
export class StaleError extends Schema.TaggedError<StaleError>()("StaleError", {
	count: Schema.Number,
	orphaned: Schema.optionalKey(Schema.Number),
}) {
	override get message(): string {
		const orphaned = this.orphaned ?? 0;
		const stale = this.count - orphaned;
		const parts = [
			...(stale > 0 ? [`${stale} document(s) are stale; run \`effected schema build\` and commit the result.`] : []),
			...(orphaned > 0 ? [`${orphaned} orphaned output(s) must be deleted by hand; build never will.`] : []),
		];
		return parts.join(" ");
	}
}

/**
 * The payload does not conform to the resolved document: the engine answered findings, each already reported. Exit
 * `1`: a validation verdict, the reason CI runs the command.
 *
 * @public
 */
export class ValidationFailedError extends Schema.TaggedError<ValidationFailedError>()("ValidationFailedError", {
	count: Schema.Number,
	payload: Schema.String,
	schema: Schema.String,
}) {
	override get message(): string {
		return `${this.count} finding(s): ${this.payload} does not conform to ${this.schema}`;
	}
}

/**
 * No schemastore config was found. Exit `2`: the command could not run, where exit `1` means it ran and found a
 * problem. The engine's error says what was searched; this adds the way out, which is the front end's to state because
 * it shows the command that was run.
 *
 * @public
 */
export class NoConfigError extends Schema.TaggedError<NoConfigError>()("NoConfigError", {
	/** The file names looked for. */
	names: Schema.Array(Schema.String),
	/** The directories walked, or the one explicit path checked. */
	searched: Schema.Array(Schema.String),
	/** Whether `searched` is the one path the user named. */
	explicit: Schema.Boolean,
	/** What follows `effected schema` in the example: the subcommand and its positionals, with a config path. */
	usage: Schema.String,
}) {
	override get message(): string {
		const lead = this.explicit
			? `The schemastore config ${this.searched.join(", ")} does not exist.`
			: `No schemastore config found. Looked for ${this.names.join(", ")} in: ${this.searched.join(", ")}.`;
		return `${lead}\nRun next to a config, or pass its path, for example: effected schema ${this.usage}`;
	}
}

/**
 * A schema the config declares cannot become a document: it would not convert, it carries an annotation key nothing
 * declares, or what it generated is not JSON. Exit `2`, like a config that will not load: editing the schema clears it.
 *
 * @remarks
 * Carries the library's message, which names the schema or the path within it, and its cause's.
 *
 * @public
 */
export class SchemaConfigError extends Schema.TaggedError<SchemaConfigError>()("SchemaConfigError", {
	message: Schema.String,
}) {}

/**
 * A file the run needs could not be read or written, or the validation engine could not run. Exit `3`, the
 * infrastructure tier.
 *
 * @public
 */
export class SchemaRunError extends Schema.TaggedError<SchemaRunError>()("SchemaRunError", {
	message: Schema.String,
}) {}
