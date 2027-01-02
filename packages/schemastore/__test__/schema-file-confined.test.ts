import { assert, describe, it } from "@effect/vitest";
import * as AtomicFile from "@effected/files/AtomicFile";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Exit, Layer, PlatformError } from "effect";
import * as SchemaFile from "../src/SchemaFile.js";
import * as StoreDocument from "../src/StoreDocument.js";

const document = StoreDocument.StoreDocument.make({
	$schema: "http://json-schema.org/draft-07/schema#",
	$id: "https://example.com/x.schema.json",
	root: { type: "object" },
	defs: {},
});

const ROOT = "/repo";
const LINKED = "/repo/schemas/x.schema.json";
const OUTSIDE = "/outside/real.schema.json";

const env = SchemaFile.layer.pipe(
	Layer.provideMerge(
		MemoryFileSystem.layerWithPath({
			[OUTSIDE]: "old",
			[LINKED]: MemoryFileSystem.symlink(OUTSIDE),
			"/repo/escape": MemoryFileSystem.symlink("/outside"),
		}),
	),
);

/** Asserts a SchemaFileWriteError whose cause is AtomicFile's own confinement refusal. */
const assertRefused = (error: unknown) => {
	assert.instanceOf(error, SchemaFile.SchemaFileWriteError);
	// A refused write carries AtomicFile's step error; a refused makeParents its bare PlatformError.
	const failure = (error as SchemaFile.SchemaFileWriteError).cause;
	if (failure instanceof AtomicFile.AtomicFileWriteError) assert.strictEqual(failure.operation, "confine");
	else assert.instanceOf(failure, PlatformError.PlatformError);
	const cause = (
		failure instanceof AtomicFile.AtomicFileWriteError ? failure.cause : failure
	) as PlatformError.PlatformError;
	assert.strictEqual(cause.reason._tag, "PermissionDenied");
	if (cause.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
	assert.strictEqual(cause.reason.module, "AtomicFile");
	// Only makeParents fails bare: a write's refusal unwrapped from its step error would read method "write".
	if (!(failure instanceof AtomicFile.AtomicFileWriteError)) assert.strictEqual(cause.reason.method, "makeParents");
};

describe("SchemaFile.write confineTo", () => {
	it.effect("refuses a link at the target and leaves its destination alone", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip((yield* SchemaFile.SchemaFile).write(LINKED, document, { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), "old");
			assert.strictEqual(volume.readLink(LINKED), OUTSIDE);
		}).pipe(Effect.provide(env)),
	);

	it.effect("refuses a write through a linked parent and creates no directory outside the root", () =>
		Effect.gen(function* () {
			assertRefused(
				yield* Effect.flip(
					(yield* SchemaFile.SchemaFile).write("/repo/escape/new/x.schema.json", document, { confineTo: ROOT }),
				),
			);
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/outside/new"));
		}).pipe(Effect.provide(env)),
	);

	it.effect("creates an absent parent below the root", () =>
		Effect.gen(function* () {
			const outcome = yield* (yield* SchemaFile.SchemaFile).write("/repo/a/b/x.schema.json", document, {
				confineTo: ROOT,
			});
			assert.strictEqual(outcome.outcome, "written");
			const volume = yield* MemoryFileSystem.Volume;
			assert.include(volume.text("/repo/a/b/x.schema.json") ?? "", "x.schema.json");
		}).pipe(Effect.provide(env)),
	);

	it.effect('with links: "replace", replaces the link under confinement', () =>
		Effect.gen(function* () {
			yield* (yield* SchemaFile.SchemaFile).write(LINKED, document, { confineTo: ROOT, links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), "old");
			assert.strictEqual(volume.lstat(LINKED)?.kind, "file");
		}).pipe(Effect.provide(env)),
	);

	it.effect('links: "follow" with confineTo is a defect', () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				(yield* SchemaFile.SchemaFile).write("/repo/a/x.schema.json", document, { confineTo: ROOT, links: "follow" }),
			);
			assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit));
		}).pipe(Effect.provide(env)),
	);
});
