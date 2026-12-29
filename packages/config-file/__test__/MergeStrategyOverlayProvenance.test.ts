import { assert, describe, it } from "@effect/vitest";
import type * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Exit, Layer, Option, Path, Schema, SchemaTransformation } from "effect";
import type { ConfigValidationError } from "../src/ConfigFile.js";
import { ConfigFile } from "../src/ConfigFile.js";
import { ConfigMerge } from "../src/ConfigMerge.js";
import { ConfigResolver } from "../src/ConfigResolver.js";
import { mergeDocuments } from "../src/internal/overlay.js";
import { MergeStrategy } from "../src/MergeStrategy.js";
import { TomlCodec } from "../src/toml.js";
import { recordingFs } from "./helpers.js";

const Checkout = Schema.Struct({
	repo: Schema.String,
	path: Schema.String,
	access: Schema.optionalKey(Schema.Literals(["read", "write"])),
});
const Okfit = Schema.Struct({
	checkouts: Schema.Record(Schema.String, Checkout),
	server: Schema.optionalKey(Schema.Struct({ port: Schema.Number })),
});
type Okfit = typeof Okfit.Type;

const BASE = "/repo/okfit.toml";
const LOCAL = "/repo/okfit.local.toml";

// okfit's pair: the committed file declares two tables, the local file narrows one key of one of them.
const committed = `[checkouts.shared]\nrepo = "savvy-web/okf-sandbox"\npath = "bundles/shared"\n\n[checkouts.other]\nrepo = "a/b"\npath = "p"\n`;
const local = `[checkouts.shared]\naccess = "read"\n`;

const platform = (seed: MemoryFileSystem.Seed) => Layer.mergeAll(recordingFs(seed).layer, Path.layer);

const readAll = (seed: MemoryFileSystem.Seed, paths: ReadonlyArray<string> = [LOCAL, BASE]) =>
	ConfigFile.readAll(paths, {
		schema: Okfit,
		codec: TomlCodec,
		strategy: MergeStrategy.overlay<Okfit>(),
		parseOptions: { errors: "all" },
	}).pipe(Effect.provide(platform(seed)));

const parse = (text: string) => TomlCodec.parse(text);

describe("ConfigSource.document", () => {
	it.effect("under overlay, every source carries its own file's parsed document", () =>
		Effect.gen(function* () {
			const { sources } = yield* readAll({ [BASE]: committed, [LOCAL]: local });
			assert.deepStrictEqual(
				sources.map((s) => s.path),
				[LOCAL, BASE],
			);
			assert.deepStrictEqual(sources[0].document, yield* parse(local));
			assert.deepStrictEqual(sources[1]?.document, yield* parse(committed));
			// `value` is still the merged value at every index.
			assert.strictEqual(sources[0].value, sources[1]?.value);
		}),
	);

	it.effect("absent where each file decodes alone", () =>
		Effect.gen(function* () {
			const { sources } = yield* ConfigFile.readAll([BASE], {
				schema: Okfit,
				codec: TomlCodec,
				strategy: MergeStrategy.firstMatch<Okfit>(),
			}).pipe(Effect.provide(platform({ [BASE]: committed })));
			assert.isFalse(Object.hasOwn(sources[0], "document"));
		}),
	);
});

describe("ConfigMerge.originOf", () => {
	it.effect("names the file each key of okfit's pair came from", () =>
		Effect.gen(function* () {
			const documents = [yield* parse(local), yield* parse(committed)];
			assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", "shared", "access"]), Option.some(0));
			assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", "shared", "repo"]), Option.some(1));
			assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", "other"]), Option.some(1));
			assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", "missing"]), Option.none());
			assert.deepStrictEqual(ConfigMerge.originOf([], []), Option.none());
		}),
	);

	it.effect("never resolves a key to an inherited member", () =>
		Effect.gen(function* () {
			const documents = [yield* parse(local), yield* parse(committed)];
			for (const key of ["constructor", "toString", "hasOwnProperty", "__proto__"]) {
				assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", key]), Option.none(), key);
				assert.deepStrictEqual(ConfigMerge.originOf(documents, [key]), Option.none(), key);
			}
		}),
	);

	describe("a [checkouts.__proto__] table", () => {
		const proto = `[checkouts."__proto__"]\nrepo = "x/y"\npath = "p"\n`;

		it.effect("held by one file is taken whole by the merge, so it names that file", () =>
			Effect.gen(function* () {
				const documents = [yield* parse(`[server]\nport = 1\n`), yield* parse(proto)];
				const merged = mergeDocuments(documents) as { checkouts: object };
				// The merge kept it, so provenance must report it, and from the committed file.
				assert.isTrue(Object.hasOwn(merged.checkouts, "__proto__"));
				assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", "__proto__", "repo"]), Option.some(1));
				assert.isUndefined(({} as Record<string, unknown>).repo);
			}),
		);

		it.effect("merged with another file's table is kept by the merge, so it names the file that holds it", () =>
			Effect.gen(function* () {
				const documents = [yield* parse(proto), yield* parse(committed)];
				const merged = mergeDocuments(documents) as { checkouts: object };
				assert.isTrue(Object.hasOwn(merged.checkouts, "__proto__"));
				assert.strictEqual(Object.getPrototypeOf(merged.checkouts), Object.prototype);
				assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", "__proto__", "repo"]), Option.some(0));
				assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", "shared", "repo"]), Option.some(1));
				assert.isUndefined(({} as Record<string, unknown>).repo);
			}),
		);

		it.effect("a bad value inside it is attributed to the file that holds it", () =>
			Effect.gen(function* () {
				const error = (yield* Effect.flip(
					readAll({
						[BASE]: `[checkouts."__proto__"]\nrepo = "x/y"\npath = "p"\naccess = "admin"\n`,
						[LOCAL]: `[server]\nport = 1\n`,
					}),
				)) as ConfigValidationError;
				assert.deepStrictEqual(
					error.origins?.map((o) => [o.path, o.file, o.missing]),
					[[["checkouts", "__proto__", "access"], BASE, false]],
				);
			}),
		);
	});

	describe("a table named for an Object.prototype member survives a merge of two files", () => {
		const names = ["constructor", "prototype", "__proto__", "toString", "valueOf", "hasOwnProperty"] as const;
		const withTable = (name: string) => `[checkouts.${JSON.stringify(name)}]\nrepo = "x/y"\npath = "p"\n`;

		for (const name of names) {
			it.effect(`[checkouts.${name}] under overlay, beside a second file`, () =>
				Effect.gen(function* () {
					const { value, sources } = yield* readAll({
						[BASE]: withTable(name),
						[LOCAL]: `[checkouts.other]\nrepo = "c/d"\npath = "q"\n`,
					});
					assert.isTrue(Object.hasOwn(value.checkouts, name), name);
					const entry = Object.getOwnPropertyDescriptor(value.checkouts, name)?.value as Record<string, unknown>;
					assert.deepStrictEqual({ ...entry }, { repo: "x/y", path: "p" });
					assert.strictEqual(Object.getPrototypeOf(value.checkouts), Object.prototype);
					const documents = sources.map((s) => s.document);
					assert.deepStrictEqual(ConfigMerge.originOf(documents, ["checkouts", name, "repo"]), Option.some(1));
					assert.isUndefined(({} as Record<string, unknown>).repo);
				}),
			);

			it.effect(`[checkouts.${name}] under layeredMerge, narrowed by a second file`, () =>
				Effect.gen(function* () {
					const { value } = yield* ConfigFile.readAll([LOCAL, BASE], {
						schema: Okfit,
						codec: TomlCodec,
						strategy: MergeStrategy.layeredMerge<Okfit>(),
					}).pipe(
						Effect.provide(
							platform({
								[BASE]: withTable(name),
								[LOCAL]: `${withTable(name).replace('repo = "x/y"', 'repo = "a/b"')}access = "read"\n`,
							}),
						),
					);
					const entry = Object.getOwnPropertyDescriptor(value.checkouts, name)?.value as Record<string, unknown>;
					assert.deepStrictEqual({ ...entry }, { repo: "a/b", path: "p", access: "read" });
					assert.strictEqual(Object.getPrototypeOf(value.checkouts), Object.prototype);
					assert.isUndefined(({} as Record<string, unknown>).access);
				}),
			);
		}
	});

	it("a top-level array in a middle file shadows every file below it", () => {
		const documents = [{ a: { x: 1 } }, [1], { a: { y: 2 } }];
		// The merge is `{ a: { x: 1 } }`: the array beat the bottom file whole, then lost to the top.
		assert.deepStrictEqual(mergeDocuments(documents), { a: { x: 1 } });
		assert.deepStrictEqual(ConfigMerge.originOf(documents, ["a", "y"]), Option.none());
		assert.deepStrictEqual(ConfigMerge.originOf(documents, ["a", "x"]), Option.some(0));
	});

	it("a path below an atomic value names the file whose value won whole", () => {
		const documents = [{ tags: ["a"] }, { tags: ["b", "c"] }];
		assert.deepStrictEqual(ConfigMerge.originOf(documents, ["tags", 1]), Option.some(0));
	});
});

describe("ConfigFile.readAll", () => {
	it.effect("merges okfit's pair under overlay, as a service over the same paths would", () =>
		Effect.gen(function* () {
			const { value } = yield* readAll({ [BASE]: committed, [LOCAL]: local });
			assert.deepStrictEqual(value.checkouts.shared, {
				repo: "savvy-web/okf-sandbox",
				path: "bundles/shared",
				access: "read",
			});
		}),
	);

	it.effect("skips a path that does not exist", () =>
		Effect.gen(function* () {
			const { value, sources } = yield* readAll({ [BASE]: committed });
			assert.deepStrictEqual(
				sources.map((s) => s.path),
				[BASE],
			);
			assert.strictEqual(value.checkouts.shared?.access, undefined);
		}),
	);

	it.effect("fails with ConfigFileNotFoundError naming every path when none exists", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(readAll({}));
			assert.strictEqual(error._tag, "ConfigFileNotFoundError");
			if (error._tag === "ConfigFileNotFoundError") assert.deepStrictEqual(error.candidates, [LOCAL, BASE]);
			const empty = yield* Effect.flip(readAll({ [BASE]: committed }, []));
			assert.strictEqual(empty._tag, "ConfigFileNotFoundError");
		}),
	);

	it.effect("attributes a decode error to the committed file that wrote the bad value", () =>
		Effect.gen(function* () {
			const error = (yield* Effect.flip(
				readAll({ [BASE]: committed.replace(`repo = "a/b"`, "repo = 5"), [LOCAL]: local }),
			)) as ConfigValidationError;
			assert.strictEqual(error._tag, "ConfigValidationError");
			assert.deepStrictEqual(error.path, Option.some(BASE));
			assert.deepStrictEqual(
				error.origins?.map((o) => [o.path, o.file]),
				[[["checkouts", "other", "repo"], BASE]],
			);
		}),
	);

	it.effect("attributes a decode error to the local file that wrote the bad value", () =>
		Effect.gen(function* () {
			const error = (yield* Effect.flip(
				readAll({ [BASE]: committed, [LOCAL]: `[checkouts.shared]\naccess = "admin"\n` }),
			)) as ConfigValidationError;
			assert.deepStrictEqual(error.path, Option.some(LOCAL));
		}),
	);

	it.effect("a codec failure names the file that failed to parse", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(readAll({ [BASE]: "[[[ not toml", [LOCAL]: local }));
			assert.strictEqual(error._tag, "ConfigCodecError");
			if (error._tag === "ConfigCodecError") assert.strictEqual(error.path, BASE);
		}),
	);
});

describe("ConfigResolver.localOverlay with localPath", () => {
	const CFG = "/repo/x.cfg";
	const resolveWith = (seed: MemoryFileSystem.Seed, localPath: (found: string) => string) =>
		Effect.provide(
			ConfigResolver.localOverlay(ConfigResolver.explicitPath(CFG), { localPath }).resolveMatch ??
				Effect.die("resolveMatch missing"),
			platform(seed),
		);

	it.effect("finds okfit's x.cfg.local.toml beside x.cfg", () =>
		Effect.gen(function* () {
			const found = yield* resolveWith(
				{ [CFG]: "", "/repo/x.cfg.local.toml": "", "/repo/x.local.cfg": "" },
				(p) => `${p}.local.toml`,
			);
			assert.deepStrictEqual(
				found,
				Option.some({ path: "/repo/x.cfg.local.toml", dir: "/repo", filename: "x.cfg.local.toml" }),
			);
		}),
	);

	it.effect("takes a relative result against the found file's directory", () =>
		Effect.gen(function* () {
			const found = yield* resolveWith({ [CFG]: "", "/repo/overrides.toml": "" }, () => "overrides.toml");
			assert.deepStrictEqual(
				Option.map(found, (m) => m.path),
				Option.some("/repo/overrides.toml"),
			);
		}),
	);

	it.effect("finds nothing when the function names the found file itself", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* resolveWith({ [CFG]: "" }, (p) => p), Option.none());
			assert.deepStrictEqual(yield* resolveWith({ [CFG]: "" }, () => "./x.cfg"), Option.none());
		}),
	);

	it.effect("a throw from the function is a defect, not a quiet miss", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				resolveWith({ [CFG]: "" }, () => {
					throw new Error("boom");
				}),
			);
			assert.isTrue(Exit.hasDies(exit));
		}),
	);

	it.effect("keeps the local(<name>) name and overlays through a service", () =>
		Effect.gen(function* () {
			const project = ConfigResolver.explicitPath(CFG);
			const overlayResolver = ConfigResolver.localOverlay(project, { localPath: (p) => `${p}.local.toml` });
			assert.strictEqual(overlayResolver.name, "local(explicit)");
			class Cfg extends ConfigFile.Service<Cfg, Okfit>()("test/LocalPathOverlay") {}
			const layer = ConfigFile.layer(Cfg, {
				schema: Okfit,
				codec: TomlCodec,
				resolvers: [overlayResolver, project],
				strategy: MergeStrategy.overlay<Okfit>(),
			});
			const value = yield* Effect.flatMap(Cfg, (cfg) => cfg.load).pipe(
				Effect.provide(Layer.provide(layer, platform({ [CFG]: committed, "/repo/x.cfg.local.toml": local }))),
			);
			assert.strictEqual(value.checkouts.shared?.access, "read");
		}),
	);

	it("infix and localPath are exclusive by type", () => {
		const project = ConfigResolver.explicitPath(CFG);
		// @ts-expect-error -- one rule or the other, never both.
		ConfigResolver.localOverlay(project, { infix: "dev", localPath: (p: string) => p });
		ConfigResolver.localOverlay(project, { infix: "dev" });
		ConfigResolver.localOverlay(project, { localPath: (p) => p });
	});
});

describe("ConfigMerge.contributionOf over a load", () => {
	// okfit's wire: it drops a `[lint]` key it does not know and records it under `ignored`.
	const Lint = Schema.Record(Schema.String, Schema.String);
	const Config = Schema.Struct({ lint: Schema.optionalKey(Lint) }).pipe(
		Schema.decodeTo(
			Schema.Struct({ lint: Lint, ignored: Schema.Record(Schema.String, Schema.Literal(true)) }),
			SchemaTransformation.transform({
				decode: ({ lint = {} }) => {
					const known = Object.entries(lint).filter(([key]) => key === "links" || key === "stale");
					const ignored = Object.keys(lint).filter((key) => key !== "links" && key !== "stale");
					return {
						lint: Object.fromEntries(known),
						ignored: Object.fromEntries(ignored.map((key) => [key, true as const])),
					};
				},
				encode: ({ lint }) => ({ lint }),
			}),
		),
	);

	it.effect("keeps the report of an ignored key with the file that wrote it", () =>
		Effect.gen(function* () {
			const { value, sources } = yield* ConfigFile.readAll([LOCAL, BASE], {
				schema: Config,
				codec: TomlCodec,
				strategy: MergeStrategy.overlay<typeof Config.Type>(),
			}).pipe(
				Effect.provide(
					platform({
						[BASE]: '[lint]\nlinks = "warn"\nzeta = "off"\n',
						[LOCAL]: '[lint]\nstale = "info"\nalpha = "off"\n',
					}),
				),
			);
			assert.deepStrictEqual<unknown>(value.ignored, { alpha: true, zeta: true });
			const documents = sources.map((source) => source.document);
			const sourcePath = (path: ReadonlyArray<string>) =>
				path[0] !== "ignored" ? path : path.length === 1 ? undefined : ["lint", ...path.slice(1)];
			assert.deepStrictEqual(ConfigMerge.contributionOf(documents, 0, value, { sourcePath }), {
				lint: { stale: "info" },
				ignored: { alpha: true },
			});
			assert.deepStrictEqual(ConfigMerge.contributionOf(documents, 1, value, { sourcePath }), {
				lint: { links: "warn" },
				ignored: { zeta: true },
			});
		}),
	);
});
