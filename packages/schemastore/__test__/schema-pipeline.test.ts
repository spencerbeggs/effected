import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Path, Result, Schema } from "effect";
import * as SchemaFile from "../src/SchemaFile.js";
import * as SchemaPipeline from "../src/SchemaPipeline.js";
import * as SchemaTarget from "../src/SchemaTarget.js";
import * as SchemaValidator from "../src/SchemaValidator.js";
import * as SchemaVersioning from "../src/SchemaVersioning.js";
import * as StoreDocument from "../src/StoreDocument.js";

const Config = Schema.Struct({ name: Schema.String });

const target = SchemaTarget.make({
	schema: Config,
	$id: "https://example.com/config.schema.json",
	path: "schemas/config.schema.json",
});

// A target whose root description carries no docs URL, firing the lint's
// DescriptionWithoutUrl advisory — which must NOT block under the default
// policy.
const advisoryTarget = SchemaTarget.make({
	schema: Config.annotate({ description: "Build configuration" }),
	$id: "https://example.com/advisory.schema.json",
	path: "schemas/advisory.schema.json",
});

// ── Contract-gate fixtures (#556) ─────────────────────────────────────────
//
// A pinned versioned target is a PUBLISHED document: consumers pin its URL,
// so `run` refuses to rewrite it in place when its validation contract
// moves. These fixtures pair a target with the predecessor text already on
// the memfs volume, so the classification is a real comparison rather than
// a stubbed answer.

const version = (label: string): SchemaVersioning.SchemaVersion =>
	Result.getOrThrow(SchemaVersioning.parseResult(label));

// Sync all the way down — `fromSchemaResult` and `serializeResult` are the
// package's own Result primitives, so no fixture pre-runs an Effect.
const emitted = (schema: Schema.Constraint, $id: string): string =>
	Result.getOrThrow(Result.getOrThrow(StoreDocument.fromSchemaResult(schema, { $id })).serializeResult());

// The predecessor's `required` carries an extra member, so the successor
// generated from `Config` reads as a CONTRACT change.
const Wider = Schema.Struct({ name: Schema.String, extra: Schema.String });

const PINNED_ID = "https://example.com/schemas/pinned-5.0.0.json";
const PINNED_PATH = "/schemas/5.0.0/pinned-5.0.0.json";
const pinnedTarget = SchemaTarget.make({
	schema: Config,
	$id: PINNED_ID,
	name: "pinned",
	path: PINNED_PATH,
	version: version("5.0.0"),
});

const SECOND_ID = "https://example.com/schemas/second-1.2.3.json";
const SECOND_PATH = "/schemas/1.2.3/second-1.2.3.json";
const secondPinnedTarget = SchemaTarget.make({
	schema: Config,
	$id: SECOND_ID,
	name: "second",
	path: SECOND_PATH,
	version: version("1.2.3"),
});

const CLEAN_ID = "https://example.com/schemas/clean-2.0.0.json";
const CLEAN_PATH = "/schemas/2.0.0/clean-2.0.0.json";
const cleanPinnedTarget = SchemaTarget.make({
	schema: Config,
	$id: CLEAN_ID,
	name: "clean",
	path: CLEAN_PATH,
	version: version("2.0.0"),
});

const PRERELEASE_ID = "https://example.com/schemas/beta-2.0.0-beta.1.json";
const PRERELEASE_PATH = "/schemas/2.0.0-beta.1/beta-2.0.0-beta.1.json";
const prereleaseTarget = SchemaTarget.make({
	schema: Config,
	$id: PRERELEASE_ID,
	name: "beta",
	path: PRERELEASE_PATH,
	version: version("2.0.0-beta.1"),
});

const UNVERSIONED_ID = "https://example.com/schemas/plain.json";
const UNVERSIONED_PATH = "/schemas/plain.json";
const unversionedTarget = SchemaTarget.make({
	schema: Config,
	$id: UNVERSIONED_ID,
	path: UNVERSIONED_PATH,
});

// Same contract, different prose — classifies as "annotations", which is
// transparently replaceable and must be rewritten in place even on a pinned
// document.
const ANNOTATED_ID = "https://example.com/schemas/annotated-3.0.0.json";
const ANNOTATED_PATH = "/schemas/3.0.0/annotated-3.0.0.json";
const annotatedTarget = SchemaTarget.make({
	schema: Config.annotate({ description: "After\nhttps://example.com/docs" }),
	$id: ANNOTATED_ID,
	name: "annotated",
	path: ANNOTATED_PATH,
	version: version("3.0.0"),
});

// One memory volume behind BOTH the `SchemaFile` layer and the inspection
// view: `memory` is bound once and merged by reference, so layer
// memoization gives the reads and the writes the same volume.
//
// `layerWith` RE-SEEDS on every build, so a `MemoryFileSystem.Volume`
// resolved under a SECOND `Effect.provide` of the same layer value is a fresh
// volume holding the seed — which makes "nothing was written" pass vacuously.
// Every test below therefore resolves the volume INSIDE the one program it
// provides. (Caught by the corrupted-file repair case, whose read-back is the
// only assertion here that a fresh volume cannot satisfy.)
const memLayers = (
	seed: MemoryFileSystem.Seed,
	validator: Layer.Layer<SchemaValidator.SchemaValidator> = SchemaValidator.layerNoop,
	faults?: MemoryFileSystem.Faults,
) => {
	const memory = MemoryFileSystem.layerWith(seed, { faults });
	const base = Layer.mergeAll(memory, Path.layer);
	return Layer.mergeAll(SchemaFile.layer.pipe(Layer.provide(base)), base, validator);
};

// Any write attempt dies — a defect the pipeline's error mapping cannot
// absorb, so a "never written" proof cannot pass by a recovered failure.
const noWrites = (reason: string): MemoryFileSystem.Faults => ({
	makeDirectory: MemoryFileSystem.die(new Error(reason)),
	writeFile: MemoryFileSystem.die(new Error(reason)),
	writeFileString: MemoryFileSystem.die(new Error(reason)),
	open: MemoryFileSystem.die(new Error(reason)),
	rename: MemoryFileSystem.die(new Error(reason)),
});

describe("SchemaPipeline", () => {
	describe("run", () => {
		it.effect("generates, gates and writes each target, answering results as values", () =>
			Effect.gen(function* () {
				const results = yield* SchemaPipeline.run([target]);
				assert.strictEqual(results.length, 1);
				assert.strictEqual(results[0]?.$id, "https://example.com/config.schema.json");
				assert.strictEqual(results[0]?.outcome, "written");
				assert.strictEqual(results[0]?.change, "created");
				const volume = yield* MemoryFileSystem.Volume;
				assert.deepStrictEqual(volume.paths(), ["/schemas/config.schema.json"]);
			}).pipe(Effect.provide(memLayers({}))),
		);

		// The policy default, and the reason it is a default rather than a
		// hardcode: an advisory is reported, not enforced.
		it.effect("advisory findings are returned but do not block", () =>
			Effect.gen(function* () {
				const results = yield* Effect.provide(SchemaPipeline.run([advisoryTarget]), memLayers({}));
				const advisories = results[0]?.findings.filter((finding) => finding.severity === "advisory") ?? [];
				assert.isAtLeast(advisories.length, 1, "the description-without-url advisory should be reported");
				assert.strictEqual(results[0]?.outcome, "written", "an advisory must not stop the write");
			}),
		);

		it.effect("a blocking finding fails with SchemaGateError and the file is never written", () =>
			Effect.gen(function* () {
				// A validator that rejects, standing in for a real engine finding.
				const rejecting = SchemaValidator.layerTest({
					validate: () =>
						Effect.succeed([
							SchemaValidator.ValidationFinding.make({ path: "/type", message: "rejected", keyword: "type" }),
						]),
				});
				const error = yield* Effect.provide(
					Effect.gen(function* () {
						const error = yield* Effect.flip(SchemaPipeline.run([target]));
						const volume = yield* MemoryFileSystem.Volume;
						assert.deepStrictEqual(volume.paths(), [], "the gate-failing document never lands");
						return error;
					}),
					memLayers({}, rejecting, noWrites("must not write a document that failed its gate")),
				);
				assert.instanceOf(error, SchemaPipeline.SchemaGateError);
				assert.strictEqual(error.$id, "https://example.com/config.schema.json");
				assert.strictEqual(error.findings.length, 1);
				assert.strictEqual(error.findings[0]?.source, "validator");
				assert.strictEqual(error.findings[0]?.check, "type", "the engine keyword carries into the finding");
			}),
		);

		// The overridable half of the policy: a consumer who disagrees
		// replaces the predicate rather than re-implementing the loop.
		it.effect("a custom blocking predicate can block on an advisory, or tolerate a warning", () =>
			Effect.gen(function* () {
				const strict = yield* Effect.flip(
					Effect.provide(SchemaPipeline.run([advisoryTarget], { blocking: () => true }), memLayers({})),
				);
				assert.instanceOf(strict, SchemaPipeline.SchemaGateError);

				const permissive = yield* Effect.provide(
					SchemaPipeline.run([target], { blocking: () => false }),
					memLayers(
						{},
						SchemaValidator.layerTest({
							validate: () =>
								Effect.succeed([SchemaValidator.ValidationFinding.make({ path: "", message: "ignored" })]),
						}),
					),
				);
				assert.strictEqual(permissive[0]?.outcome, "written", "a tolerated warning still writes");
				assert.strictEqual(permissive[0]?.findings.length, 1, "and is still reported as a value");
			}),
		);

		// `run` is now all-or-nothing rather than merely fail-fast: the gate
		// still stops the walk at the first blocked target, and no target
		// before it has been written either, because writes are a second
		// phase. "Later targets untouched" is only the weaker half of that,
		// which is why the name below states the whole guarantee.
		it.effect("writes nothing when a target fails its gate, before or after it", () =>
			Effect.gen(function* () {
				// Rejects only the FIRST target, so the second would pass on
				// its own — it must still never be reached.
				const selective = SchemaValidator.layerTest({
					validate: (document) =>
						Effect.succeed(
							document.$id === "https://example.com/config.schema.json"
								? [SchemaValidator.ValidationFinding.make({ path: "", message: "boom" })]
								: [],
						),
				});
				const error = yield* Effect.provide(
					Effect.gen(function* () {
						const error = yield* Effect.flip(SchemaPipeline.run([target, advisoryTarget]));
						const volume = yield* MemoryFileSystem.Volume;
						assert.deepStrictEqual(volume.paths(), [], "nothing is written when the first target fails");
						return error;
					}),
					memLayers({}, selective),
				);
				assert.instanceOf(error, SchemaPipeline.SchemaGateError);
				assert.strictEqual(error.$id, "https://example.com/config.schema.json");
			}),
		);

		it.effect("runOne answers a single result without indexing", () =>
			Effect.gen(function* () {
				const result = yield* Effect.provide(SchemaPipeline.runOne(target), memLayers({}));
				assert.strictEqual(result.outcome, "written");
				assert.strictEqual(result.$id, "https://example.com/config.schema.json");
			}),
		);

		// #688 — a target-level jsonSchema option threads through to
		// StoreDocument.fromSchema, so a consumer can reproduce a document
		// generated under an option other than the package default.
		it.effect('passes target.jsonSchema through so the written document is open under onExcessProperty: "ignore"', () =>
			Effect.gen(function* () {
				const openTarget = SchemaTarget.make({
					schema: Config,
					$id: "https://example.com/open.schema.json",
					path: "schemas/open.schema.json",
					jsonSchema: { onExcessProperty: "ignore" },
				});
				const layersUnderTest = memLayers({});
				const document = yield* Effect.provide(
					Effect.gen(function* () {
						yield* SchemaPipeline.run([openTarget]);
						const volume = yield* MemoryFileSystem.Volume;
						const text = volume.text("schemas/open.schema.json");
						assert.isDefined(text);
						return JSON.parse(text) as Record<string, unknown>;
					}),
					layersUnderTest,
				);
				assert.strictEqual(document.additionalProperties, true);
			}),
		);

		it.effect("passes target.rootAnnotations through so the written document carries the override", () =>
			Effect.gen(function* () {
				const annotatedTarget = SchemaTarget.make({
					schema: Config,
					$id: "https://example.com/annotated.schema.json",
					path: "schemas/annotated.schema.json",
					rootAnnotations: { title: "T" },
				});
				const layersUnderTest = memLayers({});
				const document = yield* Effect.provide(
					Effect.gen(function* () {
						yield* SchemaPipeline.run([annotatedTarget]);
						const volume = yield* MemoryFileSystem.Volume;
						const text = volume.text("schemas/annotated.schema.json");
						assert.isDefined(text);
						return JSON.parse(text) as Record<string, unknown>;
					}),
					layersUnderTest,
				);
				assert.strictEqual(document.title, "T");
			}),
		);

		it.effect("without jsonSchema, the written document is closed — the package default, not core's", () =>
			Effect.gen(function* () {
				const layersUnderTest = memLayers({});
				const document = yield* Effect.provide(
					Effect.gen(function* () {
						yield* SchemaPipeline.run([target]);
						const volume = yield* MemoryFileSystem.Volume;
						const text = volume.text("schemas/config.schema.json");
						assert.isDefined(text);
						return JSON.parse(text) as Record<string, unknown>;
					}),
					layersUnderTest,
				);
				assert.strictEqual(document.additionalProperties, false);
			}),
		);
	});

	// Reported by the first pipeline adopter and confirmed by probe: a
	// document built from a Schema cannot carry an undeclared keyword,
	// because fromSchema never admits one — the pipeline supplies no
	// includeAnnotationKey, and one that admitted anything undeclared
	// would fail the build. (Before effect rc.112 the same held for a
	// different reason: the Draft-07 lowering dropped it. It no longer
	// does.) UnknownKeyword is therefore unreachable
	// through the pipeline's only entry point, and the docs say so rather
	// than implying the lint gate is what stops a bad document here.
	describe("what the lint gate can actually see", () => {
		it.effect("a schema-derived document carries no undeclared keyword, so UnknownKeyword cannot fire", () =>
			Effect.gen(function* () {
				const annotated = SchemaTarget.make({
					schema: Schema.Struct({
						name: Schema.String.annotate({ "x-not-declared": { a: 1 } }),
					}).annotate({ "x-bogus-root": true, markdownDescription: "declared, survives" }),
					$id: "https://example.com/annotated.schema.json",
					path: "schemas/annotated.schema.json",
				});
				const results = yield* Effect.provide(SchemaPipeline.check([annotated]), memLayers({}));
				const findings = results[0]?.findings ?? [];
				assert.isEmpty(
					findings.filter((f) => f.check === "UnknownKeyword"),
					"the lowering dropped the undeclared keys before the lint ran",
				);
				assert.isFalse(results[0]?.blocked);

				// Prove the MECHANISM, not just the absence: an isEmpty
				// assertion would pass vacuously if the document never carried
				// the keys for some other reason. The declared family survives
				// the lowering via the carriers; the undeclared ones do not.
				const emitted = (yield* StoreDocument.fromSchema(annotated.schema, { $id: annotated.$id })).toJson();
				assert.property(emitted, "markdownDescription");
				assert.notProperty(emitted, "x-bogus-root");
				const name = (emitted.properties as Record<string, Record<string, unknown>>).name;
				assert.notProperty(name, "x-not-declared");
			}),
		);
	});

	describe("PipelineFinding", () => {
		it.effect("label falls back to the gate when the finding names no check", () =>
			Effect.gen(function* () {
				const unnamed = SchemaValidator.layerTest({
					validate: () => Effect.succeed([SchemaValidator.ValidationFinding.make({ path: "", message: "no keyword" })]),
				});
				const results = yield* Effect.provide(SchemaPipeline.check([target]), memLayers({}, unnamed));
				const finding = results[0]?.findings.find((f) => f.source === "validator");
				assert.strictEqual(finding?.label, "validator", "an engine finding with no keyword labels as its gate");
			}),
		);

		it.effect("label uses the check name when the gate named one", () =>
			Effect.gen(function* () {
				const keyworded = SchemaValidator.layerTest({
					validate: () =>
						Effect.succeed([
							SchemaValidator.ValidationFinding.make({ path: "/type", message: "bad", keyword: "type" }),
						]),
				});
				const results = yield* Effect.provide(SchemaPipeline.check([target]), memLayers({}, keyworded));
				const finding = results[0]?.findings.find((f) => f.source === "validator");
				assert.strictEqual(finding?.label, "type");
			}),
		);
	});

	// #556 — a published document's URL is pinned by consumers, so `run`
	// refuses to change its validation contract in place. The policy reads
	// the SAME `SchemaVersioning.isPinned` the version bump reads, so the
	// gate and the remedy can never disagree.
	describe("the contract-change gate", () => {
		it.effect("refuses a pinned versioned target whose contract changed, writing nothing", () =>
			Effect.gen(function* () {
				const predecessor = emitted(Wider, PINNED_ID);
				const { error, text } = yield* Effect.provide(
					Effect.gen(function* () {
						const failure = yield* Effect.flip(SchemaPipeline.run([pinnedTarget]));
						const volume = yield* MemoryFileSystem.Volume;
						return { error: failure, text: volume.text(PINNED_PATH) };
					}),
					memLayers({ [PINNED_PATH]: predecessor }),
				);
				assert.instanceOf(error, SchemaPipeline.SchemaChangeRefusedError);
				assert.strictEqual(error.targets.length, 1);
				assert.strictEqual(error.targets[0]?.$id, PINNED_ID);
				assert.strictEqual(error.targets[0]?.path, PINNED_PATH);
				assert.strictEqual(error.targets[0]?.version, "5.0.0");
				assert.strictEqual(error.targets[0]?.nextVersion, "5.1.0");
				assert.include(error.message, "5.0.0 → 5.1.0");
				assert.strictEqual(text, predecessor, "the published document is untouched");
			}),
		);

		// Total over the targets, not first-wins: two broken documents are
		// reported in one run so a repo fixes them in one pass.
		it.effect("reports EVERY blocked target in one error", () =>
			Effect.gen(function* () {
				const layers = memLayers({
					[PINNED_PATH]: emitted(Wider, PINNED_ID),
					[SECOND_PATH]: emitted(Wider, SECOND_ID),
				});
				const error = yield* Effect.flip(
					Effect.provide(SchemaPipeline.run([pinnedTarget, secondPinnedTarget]), layers),
				);
				assert.instanceOf(error, SchemaPipeline.SchemaChangeRefusedError);
				assert.deepStrictEqual(
					error.targets.map((entry) => [entry.version as string | undefined, entry.nextVersion as string | undefined]),
					[
						["5.0.0", "5.1.0"],
						["1.2.3", "1.3.0"],
					],
				);
			}),
		);

		// All-or-nothing: the clean target would have been written under the
		// old one-pass loop, because it precedes the blocked one.
		it.effect("writes NOTHING when a later target is blocked", () =>
			Effect.gen(function* () {
				const { error, wroteClean } = yield* Effect.provide(
					Effect.gen(function* () {
						const failure = yield* Effect.flip(SchemaPipeline.run([cleanPinnedTarget, pinnedTarget]));
						const volume = yield* MemoryFileSystem.Volume;
						return { error: failure, wroteClean: volume.has(CLEAN_PATH) };
					}),
					memLayers({ [PINNED_PATH]: emitted(Wider, PINNED_ID) }),
				);
				assert.instanceOf(error, SchemaPipeline.SchemaChangeRefusedError);
				assert.isFalse(wroteClean, "the clean target that precedes the blocked one is not written");
			}),
		);

		// Under the default semantic rules a contract change needs a bump, and a
		// target with no pinned label has nothing to bump: refused, the same answer
		// the tool's drift table gives.
		it.effect("an unversioned or prerelease target's contract change is refused under the default rules", () =>
			Effect.gen(function* () {
				const layers = memLayers({
					[UNVERSIONED_PATH]: emitted(Wider, UNVERSIONED_ID),
					[PRERELEASE_PATH]: emitted(Wider, PRERELEASE_ID),
				});
				const error = yield* Effect.flip(
					Effect.provide(SchemaPipeline.run([unversionedTarget, prereleaseTarget]), layers),
				);
				assert.instanceOf(error, SchemaPipeline.SchemaChangeRefusedError);
				assert.deepStrictEqual(
					error.targets.map((target) => [target.$id, target.action, target.nextVersion]),
					[
						[UNVERSIONED_ID, "refuse", undefined],
						[PRERELEASE_ID, "refuse", undefined],
					],
				);
			}),
		);

		// The shape every consumer had before the gate, now spelled as rules:
		// open rules replace the predecessor in place.
		it.effect("a target with open rules is rewritten in place", () =>
			Effect.gen(function* () {
				const layers = memLayers({ [UNVERSIONED_PATH]: emitted(Wider, UNVERSIONED_ID) });
				const open = SchemaTarget.make({
					schema: Config,
					$id: UNVERSIONED_ID,
					path: UNVERSIONED_PATH,
					changes: "open",
				});
				const results = yield* Effect.provide(SchemaPipeline.run([open]), layers);
				assert.strictEqual(results[0]?.outcome, "written");
				assert.strictEqual(results[0]?.change, "contract");
			}),
		);

		// The per-edit rule reaches the library guard too: a lost annotation is
		// refused, a reworded one written.
		it.effect("a per-edit annotation rule refuses a lost annotation in the library guard", () =>
			Effect.gen(function* () {
				const Titled = Schema.Struct({ name: Schema.String.annotate({ description: "The name" }) });
				const target = SchemaTarget.make({
					schema: Config,
					$id: UNVERSIONED_ID,
					path: UNVERSIONED_PATH,
					changes: { annotations: { removed: "refuse" } },
				});
				const error = yield* Effect.flip(
					Effect.provide(
						SchemaPipeline.run([target]),
						memLayers({ [UNVERSIONED_PATH]: emitted(Titled, UNVERSIONED_ID) }),
					),
				);
				assert.instanceOf(error, SchemaPipeline.SchemaChangeRefusedError);
				assert.strictEqual(error.targets[0]?.change, "annotations");
				assert.strictEqual(error.targets[0]?.action, "refuse");
			}),
		);

		it.effect('drift: "report" writes the pinned contract change', () =>
			Effect.gen(function* () {
				const layers = memLayers({ [PINNED_PATH]: emitted(Wider, PINNED_ID) });
				const results = yield* Effect.provide(SchemaPipeline.run([pinnedTarget], { drift: "report" }), layers);
				assert.strictEqual(results[0]?.outcome, "written");
				assert.strictEqual(results[0]?.change, "contract");
			}),
		);

		// `SchemaFile` classifies unparseable text as "contract" so a
		// corrupted generated file stays regenerable — which the default
		// policy then refuses. `drift: "report"` is the sanctioned repair path.
		it.effect('a corrupted published file is refused by default and repaired under drift: "report"', () =>
			Effect.gen(function* () {
				const corrupt = "{ this is not json";
				const refused = yield* Effect.provide(
					Effect.gen(function* () {
						const failure = yield* Effect.flip(SchemaPipeline.run([pinnedTarget]));
						const volume = yield* MemoryFileSystem.Volume;
						return { error: failure, text: volume.text(PINNED_PATH) };
					}),
					memLayers({ [PINNED_PATH]: corrupt }),
				);
				assert.instanceOf(refused.error, SchemaPipeline.SchemaChangeRefusedError);
				assert.strictEqual(refused.text, corrupt, "the corrupted file is left as it was");

				const repaired = yield* Effect.provide(
					Effect.gen(function* () {
						const results = yield* SchemaPipeline.run([pinnedTarget], { drift: "report" });
						const volume = yield* MemoryFileSystem.Volume;
						return { results, text: volume.text(PINNED_PATH) };
					}),
					memLayers({ [PINNED_PATH]: corrupt }),
				);
				assert.strictEqual(repaired.results[0]?.outcome, "written");
				assert.strictEqual(repaired.results[0]?.change, "contract");
				assert.strictEqual(repaired.text, emitted(Config, PINNED_ID), "the file is regenerated, not left broken");
			}),
		);

		// Gate precedence: a document the engine rejects would never be
		// written under any contract policy, so its classification is noise.
		it.effect("a gate failure takes precedence over a contract change", () =>
			Effect.gen(function* () {
				const rejecting = SchemaValidator.layerTest({
					validate: () => Effect.succeed([SchemaValidator.ValidationFinding.make({ path: "", message: "rejected" })]),
				});
				const layers = memLayers({ [PINNED_PATH]: emitted(Wider, PINNED_ID) }, rejecting);
				const error = yield* Effect.flip(Effect.provide(SchemaPipeline.run([pinnedTarget]), layers));
				assert.instanceOf(error, SchemaPipeline.SchemaGateError);
			}),
		);

		// Fails on the one-pass loop: the first target was written before the
		// second one's gate ran.
		it.effect("a gate failure on the SECOND target leaves the first unwritten", () =>
			Effect.gen(function* () {
				const selective = SchemaValidator.layerTest({
					validate: (document) =>
						Effect.succeed(
							document.$id === PINNED_ID ? [SchemaValidator.ValidationFinding.make({ path: "", message: "boom" })] : [],
						),
				});
				const { error, wroteClean } = yield* Effect.provide(
					Effect.gen(function* () {
						const failure = yield* Effect.flip(SchemaPipeline.run([cleanPinnedTarget, pinnedTarget]));
						const volume = yield* MemoryFileSystem.Volume;
						return { error: failure, wroteClean: volume.has(CLEAN_PATH) };
					}),
					memLayers({}, selective),
				);
				assert.instanceOf(error, SchemaPipeline.SchemaGateError);
				assert.strictEqual(error.$id, PINNED_ID);
				assert.isFalse(wroteClean, "the earlier target must not have been written");
			}),
		);

		it.effect("an annotation-only change on a pinned target is written in place", () =>
			Effect.gen(function* () {
				const before = emitted(Config.annotate({ description: "Before\nhttps://example.com/docs" }), ANNOTATED_ID);
				const layers = memLayers({ [ANNOTATED_PATH]: before });
				const results = yield* Effect.provide(SchemaPipeline.run([annotatedTarget]), layers);
				assert.strictEqual(results[0]?.change, "annotations");
				assert.strictEqual(results[0]?.outcome, "written");
			}),
		);

		it.effect("runOne fails the contract error on a pinned target", () =>
			Effect.gen(function* () {
				const layers = memLayers({ [PINNED_PATH]: emitted(Wider, PINNED_ID) });
				const error = yield* Effect.flip(Effect.provide(SchemaPipeline.runOne(pinnedTarget), layers));
				assert.instanceOf(error, SchemaPipeline.SchemaChangeRefusedError);
				assert.strictEqual(error.targets[0]?.nextVersion, "5.1.0");
			}),
		);

		// The two policies are independent axes: an advisory finding does not
		// block under `blocking`, and the drift guard refuses anyway.
		it.effect("blocking and drift are independent", () =>
			Effect.gen(function* () {
				const advisoryPinned = SchemaTarget.make({
					schema: Config.annotate({ description: "no docs url here" }),
					$id: PINNED_ID,
					name: "pinned",
					path: PINNED_PATH,
					version: version("5.0.0"),
				});
				const layers = memLayers({ [PINNED_PATH]: emitted(Wider, PINNED_ID) });
				const error = yield* Effect.flip(Effect.provide(SchemaPipeline.run([advisoryPinned]), layers));
				assert.instanceOf(
					error,
					SchemaPipeline.SchemaChangeRefusedError,
					"the advisory does not block, but the contract does",
				);
			}),
		);

		// The two phases must not re-run generation or the gates: a
		// build-once pin, wrapped in `Effect.suspend` so the recorder runs
		// per execution rather than per construction.
		it.effect("each target is validated exactly once across both phases", () =>
			Effect.gen(function* () {
				const seen: Array<string> = [];
				const counting = SchemaValidator.layerTest({
					validate: (document) =>
						Effect.suspend(() => {
							seen.push(String(document.$id));
							return Effect.succeed([]);
						}),
				});
				const layers = memLayers({}, counting);
				const results = yield* Effect.provide(SchemaPipeline.run([pinnedTarget, cleanPinnedTarget]), layers);
				assert.strictEqual(results.length, 2);
				assert.deepStrictEqual(seen, [PINNED_ID, CLEAN_ID], "one validate call per target, not one per phase");
			}),
		);

		describe("check reports the policy instead of enforcing it", () => {
			it.effect("refused answers the rules: nothing to bump, as a pinned bump is", () =>
				Effect.gen(function* () {
					const layers = memLayers({
						[PINNED_PATH]: emitted(Wider, PINNED_ID),
						[UNVERSIONED_PATH]: emitted(Wider, UNVERSIONED_ID),
						[PRERELEASE_PATH]: emitted(Wider, PRERELEASE_ID),
					});
					const results = yield* Effect.provide(
						SchemaPipeline.check([pinnedTarget, unversionedTarget, prereleaseTarget]),
						layers,
					);
					assert.strictEqual(results.length, 3, "check reports every target and never fails on policy");
					assert.deepStrictEqual(
						results.map((result) => result.refused),
						[true, true, true],
					);
					assert.deepStrictEqual(
						results.map((result) => result.change),
						["contract", "contract", "contract"],
					);
					assert.deepStrictEqual(
						results.map((result) => result.blocked),
						[false, false, false],
						"the contract policy does not move `blocked`, which answers the findings question",
					);
				}),
			);

			it.effect('refused is false under drift: "report"', () =>
				Effect.gen(function* () {
					const layers = memLayers({ [PINNED_PATH]: emitted(Wider, PINNED_ID) });
					const results = yield* Effect.provide(SchemaPipeline.check([pinnedTarget], { drift: "report" }), layers);
					assert.isFalse(results[0]?.refused);
					assert.strictEqual(results[0]?.change, "contract", "the classification is unchanged by the policy");
				}),
			);

			it.effect("check and run lower every target with a supplied toJsonSchemaDocument", () =>
				Effect.gen(function* () {
					const lowered: Array<unknown> = [];
					const toJsonSchemaDocument: typeof Schema.toJsonSchemaDocument = (source, options) => {
						lowered.push(source);
						return Schema.toJsonSchemaDocument(source, options);
					};
					const layers = memLayers({ [PINNED_PATH]: emitted(Wider, PINNED_ID) });
					yield* Effect.provide(SchemaPipeline.check([pinnedTarget], { toJsonSchemaDocument }), layers);
					yield* Effect.provide(SchemaPipeline.run([pinnedTarget], { drift: "report", toJsonSchemaDocument }), layers);
					assert.deepStrictEqual(lowered, [pinnedTarget.schema, pinnedTarget.schema]);
				}),
			);

			it.effect("checkOne carries refused", () =>
				Effect.gen(function* () {
					const layers = memLayers({ [PINNED_PATH]: emitted(Wider, PINNED_ID) });
					const result = yield* Effect.provide(SchemaPipeline.checkOne(pinnedTarget), layers);
					assert.isTrue(result.refused);
				}),
			);

			// #688 — the pinned document was generated OPEN (onExcessProperty:
			// "ignore", core's default), while this package now closes objects
			// by default. Reproducing that generation contract is the target's
			// job: omitting jsonSchema drifts to closed and reads as a contract
			// change; supplying the same jsonSchema reproduces the document
			// byte-for-contract and reads unchanged.
			describe("reproducing an open-object contract (#688)", () => {
				const OPEN_ID = "https://example.com/schemas/open-1.0.0.json";
				const OPEN_PATH = "/schemas/1.0.0/open-1.0.0.json";
				const openPredecessor = Result.getOrThrow(
					Result.getOrThrow(
						StoreDocument.fromSchemaResult(Config, { $id: OPEN_ID, jsonSchema: { onExcessProperty: "ignore" } }),
					).serializeResult(),
				);
				const openPinnedTargetWithoutOption = SchemaTarget.make({
					schema: Config,
					$id: OPEN_ID,
					name: "open",
					path: OPEN_PATH,
					version: version("1.0.0"),
				});
				const openPinnedTargetWithOption = SchemaTarget.make({
					schema: Config,
					$id: OPEN_ID,
					name: "open",
					path: OPEN_PATH,
					version: version("1.0.0"),
					jsonSchema: { onExcessProperty: "ignore" },
				});

				it.effect("without jsonSchema, drifts to closed and reads as a contract change", () =>
					Effect.gen(function* () {
						const layers = memLayers({ [OPEN_PATH]: openPredecessor });
						const result = yield* Effect.provide(SchemaPipeline.checkOne(openPinnedTargetWithoutOption), layers);
						assert.strictEqual(result.change, "contract");
						assert.isTrue(result.refused);
					}),
				);

				it.effect("with the matching jsonSchema, reproduces the document as unchanged", () =>
					Effect.gen(function* () {
						const layers = memLayers({ [OPEN_PATH]: openPredecessor });
						const result = yield* Effect.provide(SchemaPipeline.checkOne(openPinnedTargetWithOption), layers);
						assert.strictEqual(result.change, "none");
						assert.isFalse(result.refused);
					}),
				);
			});
		});
	});

	describe("check", () => {
		it.effect("reports drift without writing anything", () =>
			Effect.gen(function* () {
				const results = yield* Effect.provide(
					SchemaPipeline.check([target]),
					memLayers({}, SchemaValidator.layerNoop, noWrites("check must never write")),
				);
				assert.strictEqual(results.length, 1);
				assert.isTrue(results[0]?.wouldWrite, "a missing file would be written");
				assert.strictEqual(results[0]?.change, "created");
				assert.isFalse(results[0]?.blocked);
			}),
		);

		// check REPORTS rather than enforcing: a blocked target is not
		// mistaken for clean drift, but it also does not stop the walk.
		it.effect("marks a gate-failing target blocked instead of failing", () =>
			Effect.gen(function* () {
				const rejecting = SchemaValidator.layerTest({
					validate: () => Effect.succeed([SchemaValidator.ValidationFinding.make({ path: "", message: "rejected" })]),
				});
				const results = yield* Effect.provide(SchemaPipeline.check([target]), memLayers({}, rejecting));
				assert.strictEqual(results.length, 1);
				assert.isTrue(results[0]?.blocked, "a blocked target must not read as clean drift");
			}),
		);

		// The reason check is total where run is fail-fast: a repo with
		// several broken documents learns all of them in one run.
		it.effect("reports EVERY target even when an earlier one is blocked", () =>
			Effect.gen(function* () {
				const selective = SchemaValidator.layerTest({
					validate: (document) =>
						Effect.succeed(
							document.$id === "https://example.com/config.schema.json"
								? [SchemaValidator.ValidationFinding.make({ path: "", message: "boom" })]
								: [],
						),
				});
				const results = yield* Effect.provide(SchemaPipeline.check([target, advisoryTarget]), memLayers({}, selective));
				assert.strictEqual(results.length, 2, "the walk continues past a blocked target");
				assert.isTrue(results[0]?.blocked);
				assert.isFalse(results[1]?.blocked);
			}),
		);

		it.effect("checkOne answers a single result without indexing", () =>
			Effect.gen(function* () {
				const result = yield* Effect.provide(SchemaPipeline.checkOne(target), memLayers({}));
				assert.strictEqual(result.$id, "https://example.com/config.schema.json");
				assert.isTrue(result.wouldWrite);
				assert.isFalse(result.blocked);
			}),
		);
	});

	describe("the diff inputs", () => {
		it.effect("check returns generated text, and existing only when the file exists", () =>
			Effect.gen(function* () {
				const canonical = emitted(Config, target.$id);
				const onDisk = `${canonical.trimEnd()}\n\n`;
				const missing = yield* Effect.provide(SchemaPipeline.checkOne(target), memLayers({}));
				assert.strictEqual(missing.generated, canonical);
				assert.isFalse(Object.hasOwn(missing, "existing"));

				const present = yield* Effect.provide(SchemaPipeline.checkOne(target), memLayers({ [target.path]: onDisk }));
				assert.strictEqual(present.generated, canonical);
				assert.strictEqual(present.existing, onDisk);
			}),
		);
	});
});
