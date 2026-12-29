import { assert, describe, it } from "@effect/vitest";
import * as AtomicFile from "@effected/files/AtomicFile";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, PlatformError, Schema } from "effect";
import { ConfigFile, ConfigFileWriteError } from "../src/ConfigFile.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import { JsonCodec } from "../src/JsonCodec.js";
import { MergeStrategy } from "../src/MergeStrategy.js";

class AppShape extends Schema.Class<AppShape>("AppShape")({ port: Schema.Number }) {}
class AppConfig extends ConfigFile.Service<AppConfig, AppShape>()("test/ConfinedConfig") {}

const ROOT = "/app";
const LINKED = "/app/.apprc";
const OUTSIDE = "/outside/real.apprc";
const OLD = '{"port":1}';

const env = (options: { readonly defaultPath?: string; readonly links?: "replace" }) =>
	ConfigFile.layer(AppConfig, {
		schema: AppShape,
		codec: JsonCodec,
		resolvers: [ConfigResolver.explicitPath(LINKED)],
		strategy: MergeStrategy.firstMatch<AppShape>(),
		confineTo: ROOT,
		...(options.links !== undefined && { links: options.links }),
		...(options.defaultPath !== undefined && { defaultPath: Effect.succeed(options.defaultPath) }),
	}).pipe(
		Layer.provideMerge(
			MemoryFileSystem.layerWithPath({
				[OUTSIDE]: OLD,
				[LINKED]: MemoryFileSystem.symlink(OUTSIDE),
				"/app/escape": MemoryFileSystem.symlink("/outside"),
			}),
		),
	);

/** Asserts a ConfigFileWriteError whose cause is AtomicFile's own confinement refusal. */
const assertRefused = (error: unknown) => {
	assert.instanceOf(error, ConfigFileWriteError);
	// A refused write carries AtomicFile's step error; a refused makeParents its bare PlatformError.
	const failure = (error as ConfigFileWriteError).cause;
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

describe("ConfigFile confineTo", () => {
	it.effect("write refuses a link at the target and leaves its destination alone", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip((yield* AppConfig).write(new AppShape({ port: 2 }), LINKED)));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), OLD);
			assert.strictEqual(volume.readLink(LINKED), OUTSIDE);
		}).pipe(Effect.provide(env({}))),
	);

	it.effect("write refuses a path outside the root", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip((yield* AppConfig).write(new AppShape({ port: 2 }), "/elsewhere.json")));
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/elsewhere.json"));
		}).pipe(Effect.provide(env({}))),
	);

	it.effect("write inside the root succeeds", () =>
		Effect.gen(function* () {
			yield* (yield* AppConfig).write(new AppShape({ port: 2 }), "/app/plain.json");
			const volume = yield* MemoryFileSystem.Volume;
			assert.deepStrictEqual(JSON.parse(volume.text("/app/plain.json") ?? ""), { port: 2 });
		}).pipe(Effect.provide(env({}))),
	);

	it.effect("save refuses the linked source it found", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip((yield* AppConfig).save(new AppShape({ port: 3 }))));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), OLD);
		}).pipe(Effect.provide(env({}))),
	);

	it.effect('update with links: "replace" replaces the linked source under confinement', () =>
		Effect.gen(function* () {
			const updated = yield* (yield* AppConfig).update((current) => new AppShape({ port: current.port + 1 }));
			assert.strictEqual(updated.port, 2);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), OLD);
			assert.strictEqual(volume.lstat(LINKED)?.kind, "file");
		}).pipe(Effect.provide(env({ links: "replace" }))),
	);
});

describe("ConfigFile confineTo with a defaultPath", () => {
	const nothingFound = (defaultPath: string) =>
		ConfigFile.layer(AppConfig, {
			schema: AppShape,
			codec: JsonCodec,
			resolvers: [ConfigResolver.explicitPath("/app/absent.json")],
			strategy: MergeStrategy.layeredMerge<AppShape>(),
			confineTo: ROOT,
			defaultPath: Effect.succeed(defaultPath),
		}).pipe(
			Layer.provideMerge(
				MemoryFileSystem.layerWithPath({
					[OUTSIDE]: OLD,
					[ROOT]: MemoryFileSystem.directory(),
					"/app/escape": MemoryFileSystem.symlink("/outside"),
				}),
			),
		);

	it.effect("save through a linked parent is refused and creates no directory outside the root", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip((yield* AppConfig).save(new AppShape({ port: 4 }))));
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/outside/new"));
		}).pipe(Effect.provide(nothingFound("/app/escape/new/config.json"))),
	);

	it.effect("save creates an absent parent below the root", () =>
		Effect.gen(function* () {
			yield* (yield* AppConfig).save(new AppShape({ port: 5 }));
			const volume = yield* MemoryFileSystem.Volume;
			assert.deepStrictEqual(JSON.parse(volume.text("/app/a/b/config.json") ?? ""), { port: 5 });
		}).pipe(Effect.provide(nothingFound("/app/a/b/config.json"))),
	);
});
