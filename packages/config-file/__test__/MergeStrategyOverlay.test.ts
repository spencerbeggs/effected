import { assert, describe, it } from "@effect/vitest";
import type * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import * as TomlDateTime from "@effected/toml/TomlDateTime";
import { Effect, Layer, Option, Path, Schema } from "effect";
import type { ConfigFileShape, ConfigValidationError } from "../src/ConfigFile.js";
import { ConfigFile } from "../src/ConfigFile.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import { mergeDocuments, originOf, splitDocument } from "../src/internal/overlay.js";
import { MergeStrategy } from "../src/MergeStrategy.js";
import { TomlCodec } from "../src/toml.js";
import type { RecordingFs } from "./helpers.js";
import { recordingFs } from "./helpers.js";

const Checkout = Schema.Struct({
	repo: Schema.String,
	path: Schema.String,
	access: Schema.optionalKey(Schema.Literals(["read", "write"])),
	branch: Schema.optionalKey(Schema.String),
});
const Okfit = Schema.Struct({
	checkouts: Schema.Record(Schema.String, Checkout),
	server: Schema.optionalKey(Schema.Struct({ port: Schema.Number, host: Schema.optionalKey(Schema.String) })),
});
type Okfit = typeof Okfit.Type;
class OkfitConfig extends ConfigFile.Service<OkfitConfig, Okfit>()("test/OkfitOverlay") {}

const BASE = "/repo/okfit.toml";
const LOCAL = "/repo/okfit.local.toml";

// okfit's exact example: the committed file declares the table, the local file narrows one key.
const committed = `[checkouts.shared]\nrepo = "savvy-web/okf-sandbox"\npath = "bundles/shared"\n`;
const local = `[checkouts.shared]\naccess = "read"\n`;

const project = ConfigResolver.explicitPath(BASE);

const layerFor = (host: RecordingFs, strategy: MergeStrategy<Okfit> = MergeStrategy.overlay<Okfit>()) =>
	ConfigFile.layer(OkfitConfig, {
		schema: Okfit,
		codec: TomlCodec,
		resolvers: [ConfigResolver.localOverlay(project), project],
		strategy,
		parseOptions: { errors: "all" },
	}).pipe(Layer.provide(Layer.mergeAll(host.layer, Path.layer)));

/** Load or write okfit's pair under `strategy`, returning the result and the volume. */
const runWith = <A, E>(
	seed: MemoryFileSystem.Seed,
	strategy: MergeStrategy<Okfit>,
	body: (cfg: ConfigFileShape<Okfit>) => Effect.Effect<A, E>,
) => {
	const host = recordingFs(seed);
	return Effect.map(Effect.flatMap(OkfitConfig, body).pipe(Effect.provide(layerFor(host, strategy))), (result) => ({
		result,
		host,
	}));
};

const run = <A, E>(seed: MemoryFileSystem.Seed, body: (cfg: ConfigFileShape<Okfit>) => Effect.Effect<A, E>) =>
	runWith(seed, MergeStrategy.overlay<Okfit>(), body);

const highest = MergeStrategy.overlay<Okfit>({ newKeys: "highest" });
const lowest = MergeStrategy.overlay<Okfit>({ newKeys: "lowest" });

const failure = (seed: MemoryFileSystem.Seed) =>
	Effect.map(
		run(seed, (cfg) => Effect.flip(cfg.load)),
		({ result }) => result as ConfigValidationError,
	);

describe("MergeStrategy.overlay", () => {
	it.effect("loads okfit's partial local table over the committed one", () =>
		Effect.gen(function* () {
			const { result } = yield* run({ [BASE]: committed, [LOCAL]: local }, (cfg) => cfg.load);
			assert.deepStrictEqual(result, {
				checkouts: { shared: { repo: "savvy-web/okf-sandbox", path: "bundles/shared", access: "read" } },
			});
		}),
	);

	it.effect("control: layeredMerge rejects the same partial local file", () =>
		Effect.gen(function* () {
			const host = recordingFs({ [BASE]: committed, [LOCAL]: local });
			const error = yield* Effect.flatMap(OkfitConfig, (cfg) => Effect.flip(cfg.load)).pipe(
				Effect.provide(layerFor(host, MergeStrategy.layeredMerge<Okfit>())),
			);
			assert.strictEqual(error._tag, "ConfigValidationError");
		}),
	);

	it.effect("the higher-priority file wins a key both set; tables merge, arrays do not", () =>
		Effect.gen(function* () {
			const { result } = yield* run(
				{
					[BASE]: `${committed}[server]\nport = 1\nhost = "base"\n`,
					[LOCAL]: `[checkouts.shared]\npath = "local/path"\n[server]\nport = 2\n`,
				},
				(cfg) => cfg.load,
			);
			assert.strictEqual(result.checkouts.shared?.path, "local/path");
			assert.strictEqual(result.checkouts.shared?.repo, "savvy-web/okf-sandbox");
			assert.deepStrictEqual(result.server, { port: 2, host: "base" });
		}),
	);

	it.effect("loads the committed file alone when there is no local file", () =>
		Effect.gen(function* () {
			const { result } = yield* run({ [BASE]: committed }, (cfg) =>
				Effect.zip(
					cfg.load,
					Effect.map(cfg.discover, (sources) => sources.map((s) => s.path)),
				),
			);
			assert.deepStrictEqual(result[1], [BASE]);
			assert.strictEqual(result[0].checkouts.shared?.access, undefined);
		}),
	);

	it.effect("discover lists both files, each carrying the merged value", () =>
		Effect.gen(function* () {
			const { result } = yield* run({ [BASE]: committed, [LOCAL]: local }, (cfg) => cfg.discover);
			assert.deepStrictEqual(
				result.map((s) => [s.path, s.resolver]),
				[
					[LOCAL, "local(explicit)"],
					[BASE, "explicit"],
				],
			);
			assert.strictEqual(result[1]?.value.checkouts.shared?.access, "read");
		}),
	);

	describe("decode errors name the file the value came from", () => {
		it.effect("a bad value in the local file", () =>
			Effect.gen(function* () {
				const error = yield* failure({ [BASE]: committed, [LOCAL]: `[checkouts.shared]\naccess = "admin"\n` });
				assert.deepStrictEqual(error.path, Option.some(LOCAL));
				assert.deepStrictEqual(
					error.origins?.map((o) => [o.path, o.file, o.missing]),
					[[["checkouts", "shared", "access"], LOCAL, false]],
				);
			}),
		);

		it.effect("a bad value in the committed file", () =>
			Effect.gen(function* () {
				const error = yield* failure({
					[BASE]: `[checkouts.shared]\nrepo = 5\npath = "p"\n`,
					[LOCAL]: local,
				});
				assert.deepStrictEqual(error.path, Option.some(BASE));
				assert.deepStrictEqual(
					error.origins?.map((o) => [o.path, o.file, o.missing]),
					[[["checkouts", "shared", "repo"], BASE, false]],
				);
			}),
		);

		it.effect("one issue per file under errors: all", () =>
			Effect.gen(function* () {
				const error = yield* failure({
					[BASE]: `[checkouts.shared]\nrepo = 5\npath = "p"\n`,
					[LOCAL]: `[checkouts.shared]\naccess = "admin"\n`,
				});
				const files = new Set(error.origins?.map((o) => o.file));
				assert.deepStrictEqual([...files].sort(), [LOCAL, BASE].sort());
			}),
		);

		it.effect("a key no file supplies is attributed to the highest-priority file and marked missing", () =>
			Effect.gen(function* () {
				const error = yield* failure({ [BASE]: `[checkouts.shared]\nrepo = "r"\n`, [LOCAL]: local });
				assert.deepStrictEqual(error.path, Option.some(LOCAL));
				assert.deepStrictEqual(
					error.origins?.map((o) => [o.path, o.file, o.missing]),
					[[["checkouts", "shared", "path"], LOCAL, true]],
				);
			}),
		);

		it.effect("a local scalar shadowing a committed table is the local file's fault", () =>
			Effect.gen(function* () {
				const error = yield* failure({ [BASE]: committed, [LOCAL]: `checkouts = "oops"\n` });
				assert.deepStrictEqual(error.path, Option.some(LOCAL));
				assert.strictEqual(error.origins?.[0]?.missing, false);
			}),
		);
	});

	describe("writes put each key back in the file it came from", () => {
		it.effect("update changes the local key and leaves the committed file byte-identical", () =>
			Effect.gen(function* () {
				const { host } = yield* run({ [BASE]: committed, [LOCAL]: local }, (cfg) =>
					cfg.update((c) => ({
						...c,
						checkouts: { shared: { ...(c.checkouts.shared as typeof Checkout.Type), access: "write" } },
					})),
				);
				assert.strictEqual(host.volume.text(BASE), committed);
				const written = yield* TomlCodec.parse(host.volume.text(LOCAL) as string);
				assert.deepStrictEqual(written, { checkouts: { shared: { access: "write" } } });
			}),
		);

		it.effect("a changed committed key goes to the committed file only", () =>
			Effect.gen(function* () {
				const { host } = yield* run({ [BASE]: committed, [LOCAL]: local }, (cfg) =>
					cfg.update((c) => ({
						...c,
						checkouts: { shared: { ...(c.checkouts.shared as typeof Checkout.Type), repo: "other/repo" } },
					})),
				);
				assert.strictEqual(host.volume.text(LOCAL), local);
				const written = yield* TomlCodec.parse(host.volume.text(BASE) as string);
				assert.deepStrictEqual(written, {
					checkouts: { shared: { repo: "other/repo", path: "bundles/shared" } },
				});
			}),
		);

		it.effect("a new key under a table only the committed file has goes to the committed file", () =>
			Effect.gen(function* () {
				const seed = { [BASE]: `${committed}[server]\nport = 1\n`, [LOCAL]: local };
				const { host } = yield* run(seed, (cfg) => cfg.update((c) => ({ ...c, server: { port: 1, host: "h" } })));
				assert.strictEqual(host.volume.text(LOCAL), local);
				const written = (yield* TomlCodec.parse(host.volume.text(BASE) as string)) as Record<string, unknown>;
				assert.deepStrictEqual(written.server, { port: 1, host: "h" });
			}),
		);

		it.effect("a removed key is removed from every file, so a lower one cannot bring it back", () =>
			Effect.gen(function* () {
				const seed = { [BASE]: `${committed}[server]\nport = 1\n`, [LOCAL]: `${local}[server]\nport = 2\n` };
				const { host, result } = yield* run(seed, (cfg) =>
					Effect.andThen(
						cfg.update(({ server: _, ...rest }) => rest),
						cfg.load,
					),
				);
				assert.isFalse(Object.hasOwn(result, "server"));
				assert.notInclude(host.volume.text(BASE) as string, "server");
				assert.notInclude(host.volume.text(LOCAL) as string, "server");
			}),
		);

		it.effect("an update that changes nothing writes nothing", () =>
			Effect.gen(function* () {
				const { host } = yield* run({ [BASE]: committed, [LOCAL]: local }, (cfg) => cfg.update((c) => c));
				assert.strictEqual(host.volume.text(BASE), committed);
				assert.strictEqual(host.volume.text(LOCAL), local);
			}),
		);

		it.effect("save splits the same way and returns the file it wrote", () =>
			Effect.gen(function* () {
				const { host, result } = yield* run({ [BASE]: committed, [LOCAL]: local }, (cfg) =>
					cfg.save({
						checkouts: { shared: { repo: "savvy-web/okf-sandbox", path: "bundles/shared", access: "write" } },
					}),
				);
				assert.strictEqual(result, LOCAL);
				assert.strictEqual(host.volume.text(BASE), committed);
				assert.deepStrictEqual(yield* TomlCodec.parse(host.volume.text(LOCAL) as string), {
					checkouts: { shared: { access: "write" } },
				});
			}),
		);
	});
});

describe("MergeStrategy.overlay newKeys", () => {
	const parsed = (host: RecordingFs, file: string) =>
		Effect.map(TomlCodec.parse(host.volume.text(file) as string), (doc) => doc as Record<string, unknown>);
	const addServer = (c: Okfit): Okfit => ({ ...c, server: { port: 8080 } });
	const addHost = (c: Okfit): Okfit => ({ ...c, server: { ...(c.server as { port: number }), host: "h" } });

	it("defaults to highest, with or without an options argument", () => {
		assert.strictEqual(MergeStrategy.overlay<Okfit>().newKeys, "highest");
		assert.strictEqual(MergeStrategy.overlay<Okfit>({}).newKeys, "highest");
		assert.strictEqual(lowest.newKeys, "lowest");
	});

	describe("a new top-level key in okfit's pair", () => {
		it.effect("highest: lands in the local file, the committed file byte-identical", () =>
			Effect.gen(function* () {
				const { host } = yield* runWith({ [BASE]: committed, [LOCAL]: local }, highest, (cfg) => cfg.update(addServer));
				assert.strictEqual(host.volume.text(BASE), committed);
				assert.deepStrictEqual((yield* parsed(host, LOCAL)).server, { port: 8080 });
			}),
		);

		it.effect("lowest: lands in the committed file, the local file byte-identical", () =>
			Effect.gen(function* () {
				const { host, result } = yield* runWith({ [BASE]: committed, [LOCAL]: local }, lowest, (cfg) =>
					Effect.andThen(cfg.update(addServer), cfg.load),
				);
				assert.strictEqual(host.volume.text(LOCAL), local);
				assert.deepStrictEqual((yield* parsed(host, BASE)).server, { port: 8080 });
				assert.deepStrictEqual(result.server, { port: 8080 });
			}),
		);

		it.effect("the default (no argument) behaves as highest", () =>
			Effect.gen(function* () {
				const { host } = yield* run({ [BASE]: committed, [LOCAL]: local }, (cfg) => cfg.update(addServer));
				assert.strictEqual(host.volume.text(BASE), committed);
				assert.deepStrictEqual((yield* parsed(host, LOCAL)).server, { port: 8080 });
			}),
		);
	});

	describe("a new nested key", () => {
		const both = { [BASE]: `${committed}[server]\nport = 1\n`, [LOCAL]: `${local}[server]\nport = 2\n` };
		const baseOnly = { [BASE]: `${committed}[server]\nport = 1\n`, [LOCAL]: local };
		const localOnly = { [BASE]: committed, [LOCAL]: `${local}[server]\nport = 2\n` };

		it.effect("under a table in both files: highest puts it in the local file", () =>
			Effect.gen(function* () {
				const { host } = yield* runWith(both, highest, (cfg) => cfg.update(addHost));
				assert.strictEqual(host.volume.text(BASE), both[BASE]);
				assert.deepStrictEqual((yield* parsed(host, LOCAL)).server, { port: 2, host: "h" });
			}),
		);

		it.effect("under a table in both files: lowest puts it in the committed file", () =>
			Effect.gen(function* () {
				const { host, result } = yield* runWith(both, lowest, (cfg) => Effect.andThen(cfg.update(addHost), cfg.load));
				assert.strictEqual(host.volume.text(LOCAL), both[LOCAL]);
				assert.deepStrictEqual((yield* parsed(host, BASE)).server, { port: 1, host: "h" });
				assert.deepStrictEqual(result.server, { port: 2, host: "h" });
			}),
		);

		for (const [label, strategy] of [
			["highest", highest],
			["lowest", lowest],
		] as const) {
			it.effect(`under a table only the committed file has: the committed file (${label})`, () =>
				Effect.gen(function* () {
					const { host } = yield* runWith(baseOnly, strategy, (cfg) => cfg.update(addHost));
					assert.strictEqual(host.volume.text(LOCAL), local);
					assert.deepStrictEqual((yield* parsed(host, BASE)).server, { port: 1, host: "h" });
				}),
			);

			it.effect(`under a table only the local file has: the local file (${label})`, () =>
				Effect.gen(function* () {
					const { host } = yield* runWith(localOnly, strategy, (cfg) => cfg.update(addHost));
					assert.strictEqual(host.volume.text(BASE), committed);
					assert.deepStrictEqual((yield* parsed(host, LOCAL)).server, { port: 2, host: "h" });
				}),
			);
		}
	});

	describe("existing keys and removals are unchanged under lowest", () => {
		it.effect("a changed local key stays in the local file", () =>
			Effect.gen(function* () {
				const { host } = yield* runWith({ [BASE]: committed, [LOCAL]: local }, lowest, (cfg) =>
					cfg.update((c) => ({
						...c,
						checkouts: { shared: { ...(c.checkouts.shared as typeof Checkout.Type), access: "write" } },
					})),
				);
				assert.strictEqual(host.volume.text(BASE), committed);
				assert.deepStrictEqual(yield* parsed(host, LOCAL), { checkouts: { shared: { access: "write" } } });
			}),
		);

		it.effect("a removed key leaves every file", () =>
			Effect.gen(function* () {
				const seed = { [BASE]: `${committed}[server]\nport = 1\n`, [LOCAL]: `${local}[server]\nport = 2\n` };
				const { host, result } = yield* runWith(seed, lowest, (cfg) =>
					Effect.andThen(
						cfg.update(({ server: _, ...rest }) => rest),
						cfg.load,
					),
				);
				assert.isFalse(Object.hasOwn(result, "server"));
				assert.notInclude(host.volume.text(BASE) as string, "server");
				assert.notInclude(host.volume.text(LOCAL) as string, "server");
			}),
		);
	});
});

describe("ConfigResolver.localOverlay", () => {
	const resolve = (seed: MemoryFileSystem.Seed, target: string, infix?: string) =>
		Effect.provide(
			ConfigResolver.localOverlay(ConfigResolver.explicitPath(target), infix === undefined ? undefined : { infix })
				.resolve,
			Layer.mergeAll(recordingFs(seed).layer, Path.layer),
		);

	it.effect("finds the sibling with .local before the extension", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve({ [BASE]: "", [LOCAL]: "" }, BASE), Option.some(LOCAL));
		}),
	);

	it.effect("appends the infix to a name without an extension", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(
				yield* resolve({ "/home/.apprc": "", "/home/.apprc.dev": "" }, "/home/.apprc", "dev"),
				Option.some("/home/.apprc.dev"),
			);
		}),
	);

	it.effect("finds nothing when the wrapped resolver finds nothing, even if a sibling exists", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve({ [LOCAL]: "" }, BASE), Option.none());
		}),
	);

	it.effect("finds nothing when the sibling does not exist", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolve({ [BASE]: "" }, BASE), Option.none());
		}),
	);
});

describe("the overlay engine", () => {
	it("traces an array element to the file whose array won whole", () => {
		const docs = [{ tags: ["a"] }, { tags: ["b", "c"] }];
		assert.deepStrictEqual(originOf(docs, ["tags", 0]), { index: 0, missing: false });
		assert.deepStrictEqual(originOf([{}, { tags: ["b"] }], ["tags", 0]), { index: 1, missing: false });
	});

	it("ignores a lower table shadowed by a higher scalar", () => {
		const docs = [{ a: { x: 1 } }, { a: 5 }, { a: { y: 2 } }];
		// The run at `a` is the top file alone: the scalar below it ends the merge there.
		assert.deepStrictEqual(originOf(docs, ["a", "y"]), { index: 0, missing: true });
		assert.deepStrictEqual(originOf(docs, ["a", "x"]), { index: 0, missing: false });
	});

	it("rebuilds a scalar turned table from empty so a lower table cannot merge back in", () => {
		const docs = [{ a: 5 }, { a: { y: 2 } }];
		const split = splitDocument(docs, { a: { z: 3 } });
		assert.deepStrictEqual(split, [{ a: { z: 3 } }, { a: {} }]);
	});

	it("returns untouched files by reference", () => {
		const docs = [{ a: 1 }, { b: 2 }];
		const split = splitDocument(docs, { a: 9, b: 2 });
		assert.strictEqual(split[1], docs[1]);
		assert.deepStrictEqual(split[0], { a: 9 });
	});

	it("lowest stops at a middle file's scalar: a table below it is shadowed and never receives the key", () => {
		const docs = [{ a: { x: 1 } }, { a: 5 }, { a: { y: 2 } }];
		const split = splitDocument(docs, { a: { x: 1, z: 3 } }, "lowest");
		// The run at `a` is the top file alone, so the top file is also the lowest that has the table.
		assert.deepStrictEqual(split[0], { a: { x: 1, z: 3 } });
		assert.strictEqual(split[1], docs[1]);
		assert.strictEqual(split[2], docs[2]);
	});

	it("lowest sends a new key to the last file of a three-file run, highest to the first", () => {
		const docs = [{ a: {} }, { a: {} }, { a: {} }];
		assert.deepStrictEqual(splitDocument(docs, { a: { k: 1 } }, "lowest"), [{ a: {} }, { a: {} }, { a: { k: 1 } }]);
		assert.deepStrictEqual(splitDocument(docs, { a: { k: 1 } }, "highest"), [{ a: { k: 1 } }, { a: {} }, { a: {} }]);
	});

	describe("a __proto__ key agrees with the merge", () => {
		/** The own `__proto__` data property at `table`, or `undefined` when absent. */
		const protoOf = (document: unknown, table: string): unknown => {
			const level = (document as Record<string, unknown>)[table] as object;
			return Object.getOwnPropertyDescriptor(level, "__proto__")?.value;
		};

		it("in a table one file holds, a changed value is written to that file and merges back", () => {
			const docs = [{ server: { port: 1 } }, JSON.parse('{"checkouts": {"__proto__": {"repo": "x/y"}}}')];
			const next = JSON.parse('{"server": {"port": 1}, "checkouts": {"__proto__": {"repo": "a/b"}}}');
			const split = splitDocument(docs, next);
			assert.strictEqual(split[0], docs[0]);
			assert.deepStrictEqual(protoOf(split[1], "checkouts"), { repo: "a/b" });
			assert.deepStrictEqual(protoOf(mergeDocuments(split), "checkouts"), { repo: "a/b" });
			assert.isUndefined(({} as Record<string, unknown>).repo);
		});

		it("in a table one file holds, a removed key is removed from that file", () => {
			const docs = [
				{ server: { port: 1 } },
				JSON.parse('{"checkouts": {"__proto__": {"repo": "x/y"}, "a": {"repo": "a"}}}'),
			];
			const split = splitDocument(docs, { server: { port: 1 }, checkouts: { a: { repo: "a" } } });
			const checkouts = (split[1] as { checkouts: object }).checkouts;
			assert.isFalse(Object.hasOwn(checkouts, "__proto__"));
			assert.isFalse(Object.hasOwn((mergeDocuments(split) as { checkouts: object }).checkouts, "__proto__"));
		});

		it("a lone document's root is one file's level too", () => {
			const docs = [JSON.parse('{"__proto__": {"polluted": true}, "a": 1}')];
			const split = splitDocument(docs, { a: 1 });
			assert.isFalse(Object.hasOwn(split[0] as object, "__proto__"));
			assert.isUndefined(({} as Record<string, unknown>).polluted);
		});

		it("in a table two files merge, a changed value is written to the file that supplied it", () => {
			const docs = [{ checkouts: { b: { repo: "b" } } }, JSON.parse('{"checkouts": {"__proto__": {"repo": "x/y"}}}')];
			const next = JSON.parse('{"checkouts": {"b": {"repo": "b"}, "__proto__": {"repo": "a/b"}}}');
			const split = splitDocument(docs, next);
			assert.strictEqual(split[0], docs[0]);
			assert.deepStrictEqual(protoOf(split[1], "checkouts"), { repo: "a/b" });
			assert.deepStrictEqual(protoOf(mergeDocuments(split), "checkouts"), { repo: "a/b" });
			assert.isUndefined(({} as Record<string, unknown>).repo);
		});

		it("in a table two files merge, an unchanged one is left alone and a removed one leaves both files", () => {
			const docs = [
				JSON.parse('{"checkouts": {"__proto__": {"access": "read"}}}'),
				JSON.parse('{"checkouts": {"__proto__": {"repo": "x/y"}, "b": {"repo": "b"}}}'),
			];
			const same = splitDocument(docs, mergeDocuments(docs));
			assert.strictEqual(same[0], docs[0]);
			assert.strictEqual(same[1], docs[1]);
			const removed = splitDocument(docs, { checkouts: { b: { repo: "b" } } });
			for (const doc of removed) assert.isFalse(Object.hasOwn((doc as { checkouts: object }).checkouts, "__proto__"));
		});

		it("a constructor table two files merge splits like any table", () => {
			const docs = [
				{ checkouts: { constructor: { access: "read" } } },
				{ checkouts: { constructor: { repo: "x/y" } } },
			];
			const split = splitDocument(docs, { checkouts: { constructor: { access: "write", repo: "x/y" } } });
			assert.deepStrictEqual(split[0], { checkouts: { constructor: { access: "write" } } });
			assert.strictEqual(split[1], docs[1]);
		});
	});

	it("never writes a __proto__ key through an inherited setter", () => {
		const docs = [JSON.parse('{"__proto__": {"polluted": true}, "a": 1}'), { b: 2 }];
		splitDocument(docs, { a: 2, b: 2 });
		assert.isUndefined(({} as Record<string, unknown>).polluted);
	});
});

describe("MergeStrategy.overlay leaves a file whose values did not change alone", () => {
	// `save` encodes through the schema, and Schema.encode builds fresh arrays and
	// objects for every array field, so an untouched array is never the same
	// reference as the one in the file. A reference compare rewrote the file.
	const Tagged = Schema.Struct({
		tags: Schema.Array(Schema.String),
		hosts: Schema.Array(Schema.Struct({ name: Schema.String, ports: Schema.Array(Schema.Number) })),
		server: Schema.Struct({ port: Schema.Number }),
	});
	type Tagged = typeof Tagged.Type;
	class TaggedConfig extends ConfigFile.Service<TaggedConfig, Tagged>()("test/OverlayArrays") {}
	const APP = "/repo/app.toml";
	const APP_LOCAL = "/repo/app.local.toml";
	const appCommitted = `# committed, with a comment to keep\ntags = ["a", "b"] # inline\n\n[[hosts]]\nname = "x"\nports = [1, 2]\n\n[server]\nport = 1\n`;
	const appLocal = `[server]\nport = 2\n`;
	const appProject = ConfigResolver.explicitPath(APP);

	it.effect("save changing only a local key leaves the committed file's arrays and comments byte-identical", () =>
		Effect.gen(function* () {
			const host = recordingFs({ [APP]: appCommitted, [APP_LOCAL]: appLocal });
			const layer = ConfigFile.layer(TaggedConfig, {
				schema: Tagged,
				codec: TomlCodec,
				resolvers: [ConfigResolver.localOverlay(appProject), appProject],
				strategy: MergeStrategy.overlay<Tagged>(),
			}).pipe(Layer.provide(Layer.mergeAll(host.layer, Path.layer)));
			const written = yield* Effect.flatMap(TaggedConfig, (cfg) =>
				Effect.flatMap(cfg.load, (current) => cfg.save({ ...current, server: { port: 3 } })),
			).pipe(Effect.provide(layer));
			assert.strictEqual(written, APP_LOCAL);
			assert.strictEqual(host.volume.text(APP), appCommitted);
			assert.deepStrictEqual(yield* TomlCodec.parse(host.volume.text(APP_LOCAL) as string), { server: { port: 3 } });
		}),
	);

	it("a structurally equal leaf is untouched: arrays, nested tables in arrays, and TOML dates", () => {
		const date = TomlDateTime.LocalDate.make({ year: 2026, month: 11, day: 30 });
		const base = { tags: ["a"], hosts: [{ name: "x" }], since: date, port: 1 };
		const localDoc = { port: 2 };
		const next = {
			tags: ["a"],
			hosts: [{ name: "x" }],
			since: TomlDateTime.LocalDate.make({ year: 2026, month: 11, day: 30 }),
			port: 3,
		};
		const [splitLocal, splitBase] = splitDocument([localDoc, base], next);
		assert.strictEqual(splitBase, base);
		assert.deepStrictEqual(splitLocal, { port: 3 });
	});

	it("a changed array element still rewrites the file that owns it", () => {
		const base = { tags: ["a"], port: 1 };
		const [, splitBase] = splitDocument([{ port: 2 }, base], { tags: ["a", "b"], port: 2 });
		assert.notStrictEqual(splitBase, base);
		assert.deepStrictEqual(splitBase, { tags: ["a", "b"], port: 1 });
	});

	it("0 becoming -0 is a change, since TOML writes them differently", () => {
		const base = { zero: 0, port: 1 };
		const [, splitBase] = splitDocument([{ port: 2 }, base], { zero: -0, port: 2 });
		assert.notStrictEqual(splitBase, base);
		assert.isTrue(Object.is((splitBase as { zero: number }).zero, -0));
	});
});
