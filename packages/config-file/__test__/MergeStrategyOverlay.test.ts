import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeed } from "@effected/memfs";
import { Effect, Layer, Option, Path, Schema } from "effect";
import type { ConfigFileShape, ConfigValidationError } from "../src/ConfigFile.js";
import { ConfigFile } from "../src/ConfigFile.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import { originOf, splitDocument } from "../src/internal/overlay.js";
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

const run = <A, E>(seed: MemoryFileSystemSeed, body: (cfg: ConfigFileShape<Okfit>) => Effect.Effect<A, E>) => {
	const host = recordingFs(seed);
	return Effect.map(Effect.flatMap(OkfitConfig, body).pipe(Effect.provide(layerFor(host))), (result) => ({
		result,
		host,
	}));
};

const failure = (seed: MemoryFileSystemSeed) =>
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

describe("ConfigResolver.localOverlay", () => {
	const resolve = (seed: MemoryFileSystemSeed, target: string, infix?: string) =>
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

	it("never writes a __proto__ key through an inherited setter", () => {
		const docs = [JSON.parse('{"__proto__": {"polluted": true}, "a": 1}'), { b: 2 }];
		splitDocument(docs, { a: 2, b: 2 });
		assert.isUndefined(({} as Record<string, unknown>).polluted);
	});
});
