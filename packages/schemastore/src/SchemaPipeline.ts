/**
 * The emit pipeline over a target manifest: generate, lint, validate, gate,
 * and write each schema document.
 *
 * Requires `SchemaFile` and `SchemaValidator` in `R`; provide
 * `SchemaFile.layer` and an engine — `AjvValidator.layer` from
 * `@effected/engine/schema`, which is what the `effected schema` command
 * composes, or `SchemaValidator.layerNoop` to skip validation — plus a platform
 * `FileSystem` / `Path` at the edge. Findings come back as **values**, so
 * the package never chooses your log wording — but the gating decision,
 * which is the part that must not silently differ between consumers, has
 * one default and one override point.
 *
 * @example
 * ```ts
 * import { SchemaFile, SchemaPipeline, SchemaTarget } from "@effected/schemastore";
 * import { AjvValidator } from "@effected/engine/schema";
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { Effect, Layer, Schema } from "effect";
 *
 * const targets = [
 *   SchemaTarget.make({
 *     schema: Schema.Struct({ name: Schema.String }),
 *     $id: "https://example.com/config.schema.json",
 *     path: "schemas/config.schema.json",
 *   }),
 * ];
 *
 * const program = SchemaPipeline.run(targets).pipe(
 *   Effect.provide(Layer.mergeAll(SchemaFile.layer, AjvValidator.layer)),
 *   Effect.provide(NodeServices.layer),
 * );
 * ```
 *
 * @packageDocumentation
 */

// The verb `SchemaTarget` was defined for: generate each target's document,
// lint it, validate it with the real engine, gate on the findings, and write
// it. Orchestration only — every step belongs to a module this package
// already owns, and no JSON Schema capability is added here.
//
// A plain function rather than a `Context.Service`: it needs `SchemaFile`
// and `SchemaValidator`, which compose through `R` for free. A service would
// add a layer to wire for no capability the consumer does not already have.

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as CanonicalJson from "./CanonicalJson.js";
import * as DocumentDiff from "./DocumentDiff.js";
import * as DocumentLint from "./DocumentLint.js";
import * as DriftPolicy from "./DriftPolicy.js";
import * as SchemaFile from "./SchemaFile.js";
import type * as SchemaTarget from "./SchemaTarget.js";
import * as SchemaValidator from "./SchemaValidator.js";
import * as SchemaVersioning from "./SchemaVersioning.js";
import * as StoreDocument from "./StoreDocument.js";

/**
 * One problem found while emitting a target, from either gate, normalized
 * so a single policy predicate can judge both.
 *
 * `DocumentLint` findings keep their own severity; engine findings are
 * `"warning"` — a document the engine rejects is not advisory.
 *
 * @public
 */
export class PipelineFinding extends Schema.Class<PipelineFinding>("PipelineFinding")({
	/** Which gate produced it. */
	source: Schema.Literals(["lint", "validator"]),
	/** `"warning"` blocks under the default policy; `"advisory"` does not. */
	severity: Schema.Literals(["warning", "advisory"]),
	/** The lint check's name, or the engine keyword, when one is named. */
	check: Schema.optionalKey(Schema.String),
	/** JSON pointer into the flat document (`""` is the root). */
	path: Schema.String,
	/** Human-readable explanation. */
	message: Schema.String,
}) {
	/**
	 * What to call this finding when rendering it: the check name when the
	 * gate named one, the gate itself otherwise.
	 *
	 * Engine findings do not always carry a keyword, so without this every
	 * consumer that logs findings writes the same `finding.check ?? …`
	 * fallback.
	 */
	get label(): string {
		return this.check ?? this.source;
	}
}

/**
 * Indicates that at least one target's findings blocked under the active
 * gating policy. Carries every blocking finding, so a caller renders one
 * report instead of discovering problems one run at a time.
 *
 * @public
 */
export class SchemaGateError extends Schema.TaggedError<SchemaGateError>()("SchemaGateError", {
	/** The `$id` of the target that failed the gate. */
	$id: Schema.String,
	/** Every finding that blocked, in discovery order. */
	findings: Schema.Array(PipelineFinding),
}) {
	override get message(): string {
		return `Schema "${this.$id}" failed its gate with ${this.findings.length} blocking finding(s)`;
	}
}

/**
 * Whether {@link SchemaPipeline.run} enforces each target's
 * {@link SchemaTarget.SchemaTarget.changes} rules.
 *
 * - `"enforce"` (the default) — every target's change is decided by
 *   `DriftPolicy.decide` under its own `changes` rules, and any target the
 *   rules do not let write (`"bump"` or `"refuse"`) fails the run with
 *   {@link SchemaPipeline.SchemaChangeRefusedError} BEFORE any write. Under the default
 *   `"semantic"` rules that refuses a contract change: a pinned `version`
 *   is told the label to move to, and a target with no pinned label (none,
 *   or a prerelease) has nothing to bump. The same function answers the
 *   `effected schema` drift table, so the library and the tool enforce one
 *   policy.
 * - `"report"` — classify and report only, never refuse. Also the sanctioned REPAIR path for a published file whose
 *   text no longer parses — `SchemaFile` classifies unparseable text as
 *   `"contract"` so it stays regenerable, and the rules may refuse that
 *   classification.
 *
 * The policy reads `change`, which is content-classified under either
 * `write.compare` mode, so `"bytes"` neither strengthens nor weakens it.
 *
 * A `"bump"` is only coherent when the version participates in `path`
 * (`schemas/<version>/<name>-<version>.json`): a versioned target at a fixed
 * path compares the same file forever, and bumping `version` does not move
 * it.
 *
 * @public
 */
export type DriftEnforcement = "enforce" | "report";

/**
 * One document whose change its `changes` rules do not let write: an
 * annotation edit or a contract change, held to a bump or refused outright.
 * Each entry of {@link SchemaPipeline.SchemaChangeRefusedError}'s `targets`.
 *
 * @public
 */
export class RefusedSchemaChange extends Schema.Class<RefusedSchemaChange>("RefusedSchemaChange")({
	/** The target's `$id`. */
	$id: Schema.String,
	/** The path the document would have been written to. */
	path: Schema.String,
	/** What differs between the on-disk document and the new one. */
	change: Schema.Literals(["annotations", "contract"]),
	/** What the rules call for: a version bump, or a refusal with no way forward but an override. */
	action: Schema.Literals(["bump", "refuse"]),
	/** The target's label, when it has one. */
	version: Schema.optionalKey(SchemaVersioning.SchemaVersion),
	/** The label to publish under instead — {@link SchemaVersioning.next} of `version`; present exactly when `action` is `"bump"`. */
	nextVersion: Schema.optionalKey(SchemaVersioning.SchemaVersion),
}) {}

/**
 * Indicates that at least one target's change is refused by its `changes`
 * rules under the active {@link SchemaPipeline.DriftEnforcement}. Raised BEFORE any
 * target is written and total over the targets, so two refused documents
 * surface in one run.
 *
 * @public
 */
export class SchemaChangeRefusedError extends Schema.TaggedError<SchemaChangeRefusedError>()(
	"SchemaChangeRefusedError",
	{
		/** Every refused target, in target order. */
		targets: Schema.Array(RefusedSchemaChange),
	},
) {
	override get message(): string {
		const lines = this.targets.map((target) =>
			target.action === "bump"
				? `${target.$id}: ${target.change} change needs a version bump, ${target.version} → ${target.nextVersion}`
				: `${target.$id}: ${target.change} change is refused by its rules`,
		);
		return (
			`${this.targets.length} schema document(s) changed in a way their rules do not let write; nothing was written. ` +
			`${lines.join("; ")}. Bump a target's version, $id and path together, change its rules, ` +
			`or pass drift: "report" to rewrite in place.`
		);
	}
}

/**
 * What the pipeline did with one target.
 *
 * @public
 */
export interface PipelineResult {
	/** The target's `$id`. */
	readonly $id: string;
	/** The path the document was written to (or compared against). */
	readonly path: string;
	/** Whether the file was written. Absent from {@link SchemaPipeline.check}'s results. */
	readonly outcome: SchemaFile.WriteOutcome;
	/** What differs between the previous content and the new document. */
	readonly change: SchemaFile.WriteChange;
	/**
	 * Every finding, blocking or not — returned as a value, never logged.
	 * The package does not choose your log wording; a run that reached a
	 * result had no blocking findings under the active policy.
	 */
	readonly findings: ReadonlyArray<PipelineFinding>;
}

/**
 * What {@link SchemaPipeline.check} found for one target — the same report
 * without the write.
 *
 * @public
 */
export interface PipelineCheckResult {
	/** The target's `$id`. */
	readonly $id: string;
	/** The path compared against. */
	readonly path: string;
	/** Whether a run would touch this file. */
	readonly wouldWrite: boolean;
	/**
	 * Whether this target's findings would block a {@link SchemaPipeline.run}
	 * under the active policy — so a document that could never be written is
	 * never mistaken for clean drift.
	 */
	readonly blocked: boolean;
	/**
	 * Whether the target's `changes` rules would refuse this write under the
	 * active {@link SchemaPipeline.DriftEnforcement} — an annotation edit or a contract
	 * change alike.
	 *
	 * Read it side by side with {@link SchemaPipeline.PipelineCheckResult.blocked}: `blocked`
	 * answers "would findings block a run under `blocking`", while
	 * `refused` answers "would the drift rules refuse this write under
	 * `drift`". A drift test that reads `refused` can
	 * print the right remedy — "regenerate" is wrong advice for a target the
	 * generator will refuse; the fix is a version bump.
	 */
	readonly refused: boolean;
	/** What differs between the on-disk content and the new document. */
	readonly change: SchemaFile.WriteChange;
	/** The canonical text a build would write. */
	readonly generated: string;
	/** The file's text as it is on disk; absent when the file is missing. */
	readonly existing?: string;
	/** Every finding, blocking or not. */
	readonly findings: ReadonlyArray<PipelineFinding>;
}

/**
 * Options for {@link SchemaPipeline.run} and {@link SchemaPipeline.check}.
 *
 * @public
 */
export interface Options {
	/**
	 * Which findings block. Defaults to
	 * `(finding) => finding.severity === "warning"`.
	 *
	 * The default is a policy call, not a mechanism: `UnresolvedRef`,
	 * `UnknownKeyword` and `DepthExceeded` each describe a document that is
	 * broken for the editors it exists to serve, and `UnknownKeyword` is by
	 * construction the ajv-strict rejection set — tolerating it means
	 * shipping something the engine gate rejects. A consumer who disagrees
	 * replaces this predicate rather than re-implementing the loop.
	 *
	 * **Which findings can actually reach you here.** A `SchemaTarget`
	 * carries a `Schema`, so the pipeline's documents come from
	 * `StoreDocument.fromSchema` — which never admits an undeclared
	 * keyword: the pipeline supplies no `includeAnnotationKey`, and one
	 * that admitted anything outside the declared families would fail the
	 * build. An undeclared keyword therefore never exists to be linted.
	 * Through this entry point `UnknownKeyword` is effectively unreachable,
	 * and **the engine gate is what blocks in practice**. The lint's warning checks earn their keep on
	 * documents this pipeline did not build — a hand-assembled
	 * `StoreDocument.draft07`, or one read back off disk — and on depth,
	 * which a schema can genuinely exceed.
	 */
	readonly blocking?: (finding: PipelineFinding) => boolean;
	/**
	 * Whether {@link SchemaPipeline.run} enforces each target's `changes`
	 * rules. Defaults to `"enforce"`: a target whose rules call for a
	 * bump or a refusal is refused rather than rewritten in place. Pass
	 * `"report"` to classify and report only — including to repair a file
	 * whose on-disk text no longer parses.
	 */
	readonly drift?: DriftEnforcement;
	/**
	 * Passed through to `StoreDocument.fromSchema` for every target: the
	 * generator of the `effect` copy that built the targets' schemas, when it
	 * is not this package's own. See `StoreDocument.Options.toJsonSchemaDocument`.
	 */
	readonly toJsonSchemaDocument?: StoreDocument.Options["toJsonSchemaDocument"];
	/** Passed through to `SchemaValidator.validate`. */
	readonly validator?: SchemaValidator.Options;
	/** Passed through to `SchemaFile.write` / `SchemaFile.check`. */
	readonly write?: SchemaFile.WriteOptions;
}

const defaultBlocking = (finding: PipelineFinding): boolean => finding.severity === "warning";

// Whether the guard can refuse this target at all: under "report" never, and
// rules that write every change never refuse, so the predecessor read is skipped.
const driftGuardApplies = (target: SchemaTarget.SchemaTarget, options?: Options): boolean =>
	(options?.drift ?? "enforce") === "enforce" &&
	Option.isNone(Option.filter(DriftPolicy.presetOf(target.changes), (preset) => preset === "open"));

// ONE refusal test, on the `SchemaFile.compare` precedent: `run`'s guard and
// `check`'s reported field are answered from it, so the two can never disagree
// about the same target. The decision is `DriftPolicy.decide`'s, the function
// the tool's drift table answers from too.
const refusal = (
	target: SchemaTarget.SchemaTarget,
	checked: { readonly change: SchemaFile.WriteChange; readonly generated: string; readonly existing?: string },
	options?: Options,
): RefusedSchemaChange | undefined => {
	const { change } = checked;
	if (!driftGuardApplies(target, options) || (change !== "annotations" && change !== "contract")) {
		return undefined;
	}
	const edits =
		checked.existing === undefined
			? Option.none()
			: Option.map(
					DocumentDiff.changesOfText(checked.existing, checked.generated, { limit: 0 }),
					(changes) => changes.annotationEdits,
				);
	const decision = DriftPolicy.decide(
		{
			change,
			...(target.version !== undefined ? { version: target.version } : {}),
			...(Option.isSome(edits) ? { annotationEdits: edits.value } : {}),
		},
		target.changes,
	);
	if (decision.action === "write") {
		return undefined;
	}
	return RefusedSchemaChange.make({
		$id: target.$id,
		path: target.path,
		change,
		action: decision.action,
		...(target.version !== undefined ? { version: target.version } : {}),
		...(decision.nextVersion !== undefined ? { nextVersion: decision.nextVersion } : {}),
	});
};

// Collect both gates' findings for one target, normalized.
const gather = (
	document: StoreDocument.StoreDocument,
	options?: Options,
): Effect.Effect<
	ReadonlyArray<PipelineFinding>,
	SchemaValidator.SchemaValidatorError,
	SchemaValidator.SchemaValidator
> =>
	Effect.gen(function* () {
		const validator = yield* SchemaValidator.SchemaValidator;
		const lint = DocumentLint.lint(document).map((finding) =>
			PipelineFinding.make({
				source: "lint",
				severity: finding.severity === "warning" ? "warning" : "advisory",
				check: finding.check,
				path: finding.path,
				message: finding.message,
			}),
		);
		const validation = (yield* validator.validate(document.toJson(), options?.validator)).map((finding) =>
			PipelineFinding.make({
				source: "validator",
				severity: "warning",
				path: finding.path,
				message: finding.message,
				...(finding.keyword !== undefined ? { check: finding.keyword } : {}),
			}),
		);
		return [...lint, ...validation];
	});

const blockingFindings = (
	findings: ReadonlyArray<PipelineFinding>,
	options?: Options,
): ReadonlyArray<PipelineFinding> => findings.filter(options?.blocking ?? defaultBlocking);

const gate = (
	target: SchemaTarget.SchemaTarget,
	findings: ReadonlyArray<PipelineFinding>,
	options?: Options,
): Effect.Effect<void, SchemaGateError> => {
	const blocking = blockingFindings(findings, options);
	return blocking.length > 0 ? Effect.fail(SchemaGateError.make({ $id: target.$id, findings: blocking })) : Effect.void;
};

/**
 * Run every target: build its document, gather both gates' findings,
 * fail with a {@link SchemaPipeline.SchemaGateError} if any block, refuse a target
 * whose `changes` rules do not let it write, and write otherwise.
 *
 * **The run writes nothing unless every target passes both gates.** It
 * is two-phase: every target is generated, gated and (for a target the
 * {@link SchemaPipeline.DriftEnforcement} guards) compared against its predecessor
 * before any file is touched, and only then are the held documents
 * written in target order. A gate failure on the third target therefore
 * leaves the first two unwritten.
 *
 * Phase 2 itself is sequential and **not transactional**: a filesystem or
 * serialization failure part-way through it leaves the targets already
 * written in place, with no rollback. The guarantee is "no writes unless
 * every gate passes", not "every write or none".
 *
 * The gates run in a fixed precedence: {@link SchemaPipeline.SchemaGateError} is
 * fail-fast on the first blocked target, because a document the engine
 * rejects would never be written under any drift rules, so its
 * classification is noise. {@link SchemaPipeline.SchemaChangeRefusedError} is total
 * over the remaining targets, so two documents whose changes are refused
 * surface in one run.
 *
 * @example
 * ```ts
 * import { SchemaPipeline } from "@effected/schemastore";
 * import { Effect } from "effect";
 *
 * declare const targets: Parameters<typeof SchemaPipeline.run>[0];
 *
 * const program = SchemaPipeline.run(targets).pipe(
 *   Effect.catchTag("SchemaChangeRefusedError", (error: SchemaPipeline.SchemaChangeRefusedError) =>
 *     Effect.succeed(
 *       error.targets.map((target) => `${target.$id}: ${target.version} -> ${target.nextVersion}`),
 *     ),
 *   ),
 * );
 * ```
 *
 * @public
 */
export function run(
	targets: ReadonlyArray<SchemaTarget.SchemaTarget>,
	options?: Options,
): Effect.Effect<
	ReadonlyArray<PipelineResult>,
	| SchemaGateError
	| SchemaChangeRefusedError
	| StoreDocument.SchemaConversionError
	| StoreDocument.UndeclaredAnnotationKeyError
	| SchemaValidator.SchemaValidatorError
	| CanonicalJson.CanonicalJsonError
	| SchemaFile.SchemaFileReadError
	| SchemaFile.SchemaFileWriteError,
	SchemaFile.SchemaFile | SchemaValidator.SchemaValidator
> {
	return Effect.gen(function* () {
		const files = yield* SchemaFile.SchemaFile;
		const held: Array<{
			readonly target: SchemaTarget.SchemaTarget;
			readonly document: StoreDocument.StoreDocument;
			readonly findings: ReadonlyArray<PipelineFinding>;
		}> = [];
		const blocked: Array<RefusedSchemaChange> = [];

		// Phase 1 — generate, gate and classify. Nothing is written here.
		for (const target of targets) {
			const document = yield* StoreDocument.fromSchema(target.schema, {
				$id: target.$id,
				...(target.jsonSchema !== undefined ? { jsonSchema: target.jsonSchema } : {}),
				...(target.rootAnnotations !== undefined ? { rootAnnotations: target.rootAnnotations } : {}),
				...(options?.toJsonSchemaDocument !== undefined ? { toJsonSchemaDocument: options.toJsonSchemaDocument } : {}),
			});
			const findings = yield* gather(document, options);
			yield* gate(target, findings, options);
			if (driftGuardApplies(target, options)) {
				// The guarded target is read twice — once here, once by the
				// `write` in phase 2. Accepted deliberately: deduplicating it
				// would mean widening `SchemaFile.Shape` with a compare-then-
				// write member, and the read is skipped for rules that write
				// every change. The two phases are a snapshot;
				// a concurrent writer between them is not defended against — and
				// neither is one target in the SAME manifest sharing another's
				// `path`, which phase 1 classifies against the on-disk file both
				// will write. That is a caller error, and it reads as a
				// post-write classification: the second target compares against
				// what the first one just wrote, so two different documents at
				// one path report `change` `"contract"`.
				const refused = refusal(target, yield* files.check(target.path, document, options?.write), options);
				if (refused !== undefined) {
					blocked.push(refused);
				}
			}
			held.push({ target, document, findings });
		}
		if (blocked.length > 0) {
			return yield* Effect.fail(SchemaChangeRefusedError.make({ targets: blocked }));
		}

		// Phase 2 — write the held documents, in target order.
		const results: Array<PipelineResult> = [];
		for (const { target, document, findings } of held) {
			const { outcome, change } = yield* files.write(target.path, document, options?.write);
			results.push({ $id: target.$id, path: target.path, outcome, change, findings });
		}
		return results;
	});
}

/**
 * The same walk with **no writes** — the drift-check counterpart, for a
 * CI job asserting the committed schemas are current.
 *
 * Unlike {@link SchemaPipeline.run} this is **total over the targets**:
 * it never stops at a failing gate, and reports `blocked` per target
 * instead of failing. Reporting is the job here, and a repo with three
 * broken documents should learn that in one run rather than fixing them
 * one run at a time. A blocked target is still never mistaken for clean
 * drift — `blocked` says so explicitly.
 *
 * The error channel is left to the mechanisms that genuinely cannot
 * produce a report (generation, serialization, the engine, the read).
 *
 * @public
 */
export function check(
	targets: ReadonlyArray<SchemaTarget.SchemaTarget>,
	options?: Options,
): Effect.Effect<
	ReadonlyArray<PipelineCheckResult>,
	| StoreDocument.SchemaConversionError
	| StoreDocument.UndeclaredAnnotationKeyError
	| SchemaValidator.SchemaValidatorError
	| CanonicalJson.CanonicalJsonError
	| SchemaFile.SchemaFileReadError,
	SchemaFile.SchemaFile | SchemaValidator.SchemaValidator
> {
	return Effect.gen(function* () {
		const files = yield* SchemaFile.SchemaFile;
		const results: Array<PipelineCheckResult> = [];
		for (const target of targets) {
			const document = yield* StoreDocument.fromSchema(target.schema, {
				$id: target.$id,
				...(target.jsonSchema !== undefined ? { jsonSchema: target.jsonSchema } : {}),
				...(target.rootAnnotations !== undefined ? { rootAnnotations: target.rootAnnotations } : {}),
				...(options?.toJsonSchemaDocument !== undefined ? { toJsonSchemaDocument: options.toJsonSchemaDocument } : {}),
			});
			const findings = yield* gather(document, options);
			const checked = yield* files.check(target.path, document, options?.write);
			const { wouldWrite, change, generated, existing } = checked;
			results.push({
				$id: target.$id,
				path: target.path,
				wouldWrite,
				blocked: blockingFindings(findings, options).length > 0,
				refused: refusal(target, checked, options) !== undefined,
				change,
				generated,
				...(existing !== undefined ? { existing } : {}),
				findings,
			});
		}
		return results;
	});
}

/**
 * {@link SchemaPipeline.run} for a single target, answering its one
 * result directly — so a caller with one target does not index into an
 * array and prove to the type system that element zero exists.
 *
 * @public
 */
export function runOne(
	target: SchemaTarget.SchemaTarget,
	options?: Options,
): Effect.Effect<
	PipelineResult,
	| SchemaGateError
	| SchemaChangeRefusedError
	| StoreDocument.SchemaConversionError
	| StoreDocument.UndeclaredAnnotationKeyError
	| SchemaValidator.SchemaValidatorError
	| CanonicalJson.CanonicalJsonError
	| SchemaFile.SchemaFileReadError
	| SchemaFile.SchemaFileWriteError,
	SchemaFile.SchemaFile | SchemaValidator.SchemaValidator
> {
	return run([target], options).pipe(Effect.map((results) => results[0] as PipelineResult));
}

/**
 * {@link SchemaPipeline.check} for a single target, answering its one
 * result directly.
 *
 * @public
 */
export function checkOne(
	target: SchemaTarget.SchemaTarget,
	options?: Options,
): Effect.Effect<
	PipelineCheckResult,
	| StoreDocument.SchemaConversionError
	| StoreDocument.UndeclaredAnnotationKeyError
	| SchemaValidator.SchemaValidatorError
	| CanonicalJson.CanonicalJsonError
	| SchemaFile.SchemaFileReadError,
	SchemaFile.SchemaFile | SchemaValidator.SchemaValidator
> {
	return check([target], options).pipe(Effect.map((results) => results[0] as PipelineCheckResult));
}
