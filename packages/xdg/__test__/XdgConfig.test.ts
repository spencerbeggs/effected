import { assert, describe, it } from "@effect/vitest";
import { ConfigFile, JsonCodec, MergeStrategy } from "@effected/config-file";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option, Path, PlatformError, Schema } from "effect";
import type { XdgPlatform } from "../src/index.js";
import { AppDirs, CurrentPlatform, Xdg, XdgConfig, XdgPaths } from "../src/index.js";

const paths = XdgPaths.make({
	home: "/home/ada",
	configHome: "/home/ada/.config",
	configDirs: ["/etc/xdg", "/opt/xdg"],
	dataDirs: ["/usr/share"],
});

/**
 * A real in-memory volume where every `present` path holds `files[path]` (or an
 * empty file), every `denied` path is seeded too but its probe raises
 * PermissionDenied, and everything else is honestly absent. Seeding the denied
 * paths makes the fault load-bearing: with it disarmed the probe would FIND
 * them. `probed` records every path the resolver actually looked at, when the
 * probe executes, so short-circuiting is observable.
 */
const fsFixture = (options: {
	readonly present?: ReadonlyArray<string>;
	readonly files?: Readonly<Record<string, string>>;
	readonly denied?: ReadonlyArray<string>;
	readonly probed?: Array<string>;
}) =>
	MemoryFileSystem.layerWith(
		Object.fromEntries(
			[...(options.present ?? []), ...(options.denied ?? [])].map((target) => [target, options.files?.[target] ?? ""]),
		),
		{
			// The spy runs before the fault, so a denied probe is recorded too.
			spies: { exists: (target) => void options.probed?.push(target) },
			faults: {
				exists: (target) => {
					if (options.denied?.includes(target)) {
						return Effect.fail(
							PlatformError.systemError({
								_tag: "PermissionDenied",
								module: "FileSystem",
								method: "exists",
								pathOrDescriptor: target,
							}),
						);
					}
					return undefined; // delegate: the volume answers
				},
			},
		},
	);

/** Platform, environment, filesystem and a resolved `AppDirs` — all in the R channel. */
const context = (options: Parameters<typeof fsFixture>[0], platform: XdgPlatform = "linux") => {
	const base = Layer.mergeAll(
		Path.layer,
		fsFixture(options),
		Layer.succeed(CurrentPlatform, platform),
		Xdg.layerFrom(paths),
	);
	return Layer.provideMerge(AppDirs.layer({ namespace: "myapp" }), base);
};

const resolve = <R>(resolver: { readonly resolve: Effect.Effect<Option.Option<string>, never, R> }) => resolver.resolve;

describe("XdgConfig.resolver", () => {
	it.effect("finds the file in the app's own config directory", () =>
		Effect.gen(function* () {
			const found = yield* resolve(XdgConfig.resolver({ filename: "rc.json" }));
			assert.deepStrictEqual(found, Option.some("/home/ada/.config/myapp/rc.json"));
		}).pipe(Effect.provide(context({ present: ["/home/ada/.config/myapp/rc.json"] }))),
	);

	it.effect("falls through to a system config dir — the search path v3 never had", () =>
		Effect.gen(function* () {
			const found = yield* resolve(XdgConfig.resolver({ filename: "rc.json" }));
			assert.deepStrictEqual(found, Option.some("/etc/xdg/myapp/rc.json"));
		}).pipe(Effect.provide(context({ present: ["/etc/xdg/myapp/rc.json"] }))),
	);

	it.effect("finds a file present ONLY in the last system dir", () =>
		Effect.gen(function* () {
			const found = yield* resolve(XdgConfig.resolver({ filename: "rc.json" }));
			assert.deepStrictEqual(found, Option.some("/opt/xdg/myapp/rc.json"));
		}).pipe(Effect.provide(context({ present: ["/opt/xdg/myapp/rc.json"] }))),
	);

	it.effect("earlier entries in XDG_CONFIG_DIRS win over later ones", () =>
		Effect.gen(function* () {
			const found = yield* resolve(XdgConfig.resolver({ filename: "rc.json" }));
			assert.deepStrictEqual(found, Option.some("/etc/xdg/myapp/rc.json"));
		}).pipe(Effect.provide(context({ present: ["/etc/xdg/myapp/rc.json", "/opt/xdg/myapp/rc.json"] }))),
	);

	it.effect("the app's own directory beats every system dir", () =>
		Effect.gen(function* () {
			const found = yield* resolve(XdgConfig.resolver({ filename: "rc.json" }));
			assert.deepStrictEqual(found, Option.some("/home/ada/.config/myapp/rc.json"));
		}).pipe(
			Effect.provide(
				context({
					present: ["/home/ada/.config/myapp/rc.json", "/etc/xdg/myapp/rc.json", "/opt/xdg/myapp/rc.json"],
				}),
			),
		),
	);

	it.effect("short-circuits: candidates after the first hit are never probed", () =>
		Effect.gen(function* () {
			const probed: Array<string> = [];
			yield* resolve(XdgConfig.resolver({ filename: "rc.json" })).pipe(
				Effect.provide(context({ present: ["/home/ada/.config/myapp/rc.json"], probed })),
			);
			assert.deepStrictEqual(probed, ["/home/ada/.config/myapp/rc.json"]);
		}),
	);

	it.effect("an UNREADABLE candidate does not hide a readable one behind it", () =>
		Effect.gen(function* () {
			// This is the v3 bug. Its resolver wrapped the whole probe in one
			// `catchAll`, so an EACCES on the first candidate returned `none` and the
			// remaining search path was never consulted.
			const found = yield* resolve(XdgConfig.resolver({ filename: "rc.json" }));
			assert.deepStrictEqual(found, Option.some("/etc/xdg/myapp/rc.json"));
		}).pipe(
			Effect.provide(
				context({
					denied: ["/home/ada/.config/myapp/rc.json"],
					present: ["/etc/xdg/myapp/rc.json"],
				}),
			),
		),
	);

	it.effect("is None when the file is nowhere on the search path", () =>
		Effect.gen(function* () {
			const found = yield* resolve(XdgConfig.resolver({ filename: "rc.json" }));
			assert.isTrue(Option.isNone(found));
		}).pipe(Effect.provide(context({}))),
	);
});

describe("XdgConfig.nativeResolver", () => {
	it.effect("probes the macOS Application Support directory", () =>
		Effect.gen(function* () {
			const found = yield* resolve(XdgConfig.nativeResolver({ namespace: "myapp", filename: "rc.json" }));
			assert.deepStrictEqual(found, Option.some("/home/ada/Library/Application Support/myapp/rc.json"));
		}).pipe(Effect.provide(context({ present: ["/home/ada/Library/Application Support/myapp/rc.json"] }, "darwin"))),
	);

	it.effect("returns None on linux WITHOUT probing — XDG already owns ~/.config there", () =>
		Effect.gen(function* () {
			const probed: Array<string> = [];
			const found = yield* resolve(XdgConfig.nativeResolver({ namespace: "myapp", filename: "rc.json" })).pipe(
				Effect.provide(context({ probed }, "linux")),
			);
			assert.isTrue(Option.isNone(found));
			assert.deepStrictEqual(probed, []);
		}),
	);

	it.effect("absorbs an unreadable native directory into None", () =>
		Effect.gen(function* () {
			const found = yield* resolve(XdgConfig.nativeResolver({ namespace: "myapp", filename: "rc.json" }));
			assert.isTrue(Option.isNone(found));
		}).pipe(Effect.provide(context({ denied: ["/home/ada/Library/Application Support/myapp/rc.json"] }, "darwin"))),
	);
});

describe("XdgConfig.savePath", () => {
	it.effect("joins the filename onto the app's config directory", () =>
		Effect.gen(function* () {
			const target = yield* XdgConfig.savePath("rc.json");
			assert.strictEqual(target, "/home/ada/.config/myapp/rc.json");
		}).pipe(Effect.provide(context({}))),
	);

	it.effect("drops into ConfigFile.defaultPath, whose slot demands a `never` channel", () =>
		Effect.gen(function* () {
			// The end-to-end proof that resolving at layer-construction time was the
			// right call: `defaultPath` is typed `Effect<string, never, RR>`, so a
			// fallible savePath simply would not fit here without an `orDie`.
			const AppShape = Schema.Struct({ port: Schema.Number });
			class AppConfig extends ConfigFile.Service<AppConfig, typeof AppShape.Type>()("test/AppConfig") {}

			const configLayer = ConfigFile.layer(AppConfig, {
				schema: AppShape,
				codec: JsonCodec,
				strategy: MergeStrategy.firstMatch<typeof AppShape.Type>(),
				resolvers: [XdgConfig.resolver({ filename: "rc.json" })],
				defaultPath: XdgConfig.savePath("rc.json"),
			});

			const saved = yield* Effect.gen(function* () {
				const config = yield* AppConfig;
				const loaded = yield* config.load;
				assert.deepStrictEqual(loaded, { port: 4242 });
				const target = yield* config.save({ port: 8080 });
				// Same provide, same volume: the save really landed.
				const volume = yield* MemoryFileSystem.Volume;
				assert.deepStrictEqual(JSON.parse(volume.text(target) ?? "null"), { port: 8080 });
				return target;
			}).pipe(
				Effect.provide(
					Layer.provideMerge(
						configLayer,
						context({
							present: ["/home/ada/.config/myapp/rc.json"],
							files: { "/home/ada/.config/myapp/rc.json": `{"port":4242}` },
						}),
					),
				),
			);

			assert.strictEqual(saved, "/home/ada/.config/myapp/rc.json");
		}),
	);

	// The TSDoc example pins `saveTarget: "default"`. These two pin why: a file
	// found only under $XDG_CONFIG_DIRS is the source, and under firstMatch an
	// unset saveTarget writes back into it.
	const systemOnly = {
		present: ["/etc/xdg/myapp/rc.json"],
		files: { "/etc/xdg/myapp/rc.json": `{"port":4242}` },
	};
	const AppShape = Schema.Struct({ port: Schema.Number });
	class SystemConfig extends ConfigFile.Service<SystemConfig, typeof AppShape.Type>()("test/SystemConfig") {}
	const saveOver = (saveTarget: "default" | undefined) =>
		Effect.gen(function* () {
			const config = yield* SystemConfig;
			assert.deepStrictEqual(yield* config.load, { port: 4242 });
			const target = yield* config.save({ port: 8080 });
			const volume = yield* MemoryFileSystem.Volume;
			return { target, system: volume.text("/etc/xdg/myapp/rc.json") };
		}).pipe(
			Effect.provide(
				Layer.provideMerge(
					ConfigFile.layer(SystemConfig, {
						schema: AppShape,
						codec: JsonCodec,
						strategy: MergeStrategy.firstMatch<typeof AppShape.Type>(),
						resolvers: [XdgConfig.resolver({ filename: "rc.json" })],
						defaultPath: XdgConfig.savePath("rc.json"),
						...(saveTarget !== undefined && { saveTarget }),
					}),
					context(systemOnly),
				),
			),
		);

	it.effect("control: under firstMatch an unset saveTarget writes back into the system file", () =>
		Effect.gen(function* () {
			const { target, system } = yield* saveOver(undefined);
			assert.strictEqual(target, "/etc/xdg/myapp/rc.json");
			assert.deepStrictEqual(JSON.parse(system ?? "null"), { port: 8080 });
		}),
	);

	it.effect('with saveTarget: "default", save writes the user\'s file and leaves the system file alone', () =>
		Effect.gen(function* () {
			const { target, system } = yield* saveOver("default");
			assert.strictEqual(target, "/home/ada/.config/myapp/rc.json");
			assert.deepStrictEqual(JSON.parse(system ?? "null"), { port: 4242 });
		}),
	);
});
