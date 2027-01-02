import { assert, describe, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import * as CatalogEntry from "../src/CatalogEntry.js";
import * as DriftPolicy from "../src/DriftPolicy.js";
import * as HostedSchema from "../src/HostedSchema.js";
import * as SchemastoreConfig from "../src/SchemastoreConfig.js";
import * as SchemaVersioning from "../src/SchemaVersioning.js";

const version = (label: string): SchemaVersioning.SchemaVersion =>
	Result.getOrThrow(SchemaVersioning.parseResult(label));

const Config = Schema.Struct({ name: Schema.String });
const catalog = { description: "okfit config", fileMatch: ["okfit.toml"] };
const CUSTOM = "https://raw.githubusercontent.com/o/r/main/schemas";

const one = (entry: Record<string, unknown>, top: Record<string, unknown> = {}) =>
	SchemastoreConfig.defineConfig({
		name: "test",
		outputDir: "schemas",
		baseUrl: "schemastore",
		schemas: { okfit: { schema: Config, catalog, ...entry } },
		...top,
	});

const refusedBy = (entry: Record<string, unknown>, top: Record<string, unknown>, pattern: RegExp) =>
	assert.throws(() => one(entry, top), pattern);

const only = (config: ReturnType<typeof SchemastoreConfig.defineConfig>) => {
	const [schema] = config.schemas;
	assert.isDefined(schema);
	return schema;
};

describe("defineConfig derivation", () => {
	it("schemastore + versioned: flat file, $id on json., catalog on www., url at current", () => {
		const schema = only(one({ versions: ["1.0", "1.1"] }));
		assert.strictEqual(schema.name, "okfit");
		assert.strictEqual(schema.target.path, "schemas/okfit-1.1.json");
		assert.strictEqual(schema.target.$id, "https://json.schemastore.org/okfit-1.1.json");
		assert.strictEqual(schema.target.version, "1.1");
		assert.strictEqual(schema.target.name, "okfit");
		// Under SchemaStore the frozen file's own `$id` and its catalog URL
		// sit on different hosts, so a FrozenVersion carries both.
		assert.deepStrictEqual(schema.frozen, [
			{
				version: version("1.0"),
				path: "schemas/okfit-1.0.json",
				$id: "https://json.schemastore.org/okfit-1.0.json",
				url: "https://www.schemastore.org/okfit-1.0.json",
			},
		]);
		assert.strictEqual(schema.catalog?.url, "https://www.schemastore.org/okfit-1.1.json");
		assert.deepStrictEqual(schema.catalog?.versions, {
			"1.0": "https://www.schemastore.org/okfit-1.0.json",
			"1.1": "https://www.schemastore.org/okfit-1.1.json",
		});
	});

	it("custom URL defaults to the versioned layout with one base for $id and catalog", () => {
		const schema = only(one({ versions: ["1.0", "1.1"], baseUrl: `${CUSTOM}/` }));
		assert.strictEqual(schema.target.path, "schemas/1.1/okfit-1.1.json");
		assert.strictEqual(schema.target.$id, `${CUSTOM}/1.1/okfit-1.1.json`);
		assert.strictEqual(schema.catalog?.url, schema.target.$id);
		assert.strictEqual(schema.frozen[0]?.path, "schemas/1.0/okfit-1.0.json");
		assert.strictEqual(schema.frozen[0]?.url, `${CUSTOM}/1.0/okfit-1.0.json`);
	});

	it("custom URL with layout flat", () => {
		const schema = only(one({ versions: ["1.0"], baseUrl: CUSTOM, layout: "flat" }));
		assert.strictEqual(schema.target.path, "schemas/okfit-1.0.json");
		assert.strictEqual(schema.target.$id, `${CUSTOM}/okfit-1.0.json`);
		assert.strictEqual(schema.catalog?.url, `${CUSTOM}/okfit-1.0.json`);
	});

	it("defaults current to the newest label under Order", () => {
		const schema = only(one({ versions: ["1.1", "1.0"] }));
		assert.strictEqual(schema.target.version, "1.1");
		assert.deepStrictEqual(
			schema.frozen.map((f) => f.version),
			["1.0"],
		);
	});

	it("orders current numerically, not lexically", () => {
		const schema = only(one({ versions: ["1.2", "1.10"] }));
		assert.strictEqual(schema.target.version, "1.10");
	});

	it("unversioned: name.json, url only, no frozen, no version on the target", () => {
		const schema = only(one({}));
		assert.strictEqual(schema.target.path, "schemas/okfit.json");
		assert.strictEqual(schema.target.$id, "https://json.schemastore.org/okfit.json");
		assert.isUndefined(schema.target.version);
		assert.deepStrictEqual(schema.frozen, []);
		assert.strictEqual(schema.catalog?.url, "https://www.schemastore.org/okfit.json");
		assert.isUndefined(schema.catalog?.versions);
	});

	it("explicit current generates that label and freezes the rest, even a higher one", () => {
		const schema = only(one({ versions: ["1.0", "2.0.0-alpha.1"], current: "1.0" }));
		assert.strictEqual(schema.target.version, "1.0");
		assert.deepStrictEqual(
			schema.frozen.map((f) => f.version),
			["2.0.0-alpha.1"],
		);
		assert.strictEqual(schema.catalog?.url, "https://www.schemastore.org/okfit-1.0.json");
	});

	it("catalog is optional on a custom host and absent from the resolved schema when omitted", () => {
		const config = SchemastoreConfig.defineConfig({
			name: "test",
			outputDir: "schemas",
			schemas: { okfit: { schema: Config, baseUrl: CUSTOM } },
		});
		assert.isUndefined(only(config).catalog);
	});

	it("fills top-level defaults: drift semantic, onDrift error, catalogDir under outputDir", () => {
		const config = one({});
		assert.strictEqual(config.name, "test");
		assert.strictEqual(config.outputDir, "schemas");
		assert.strictEqual(config.onDrift, "error");
		assert.strictEqual(config.catalogDir, "schemas/catalogs");
		assert.deepStrictEqual(only(config).target.changes, DriftPolicy.presets.semantic);
		assert.isTrue(SchemastoreConfig.isSchemastoreConfig(config));
	});

	it("per-entry drift and baseUrl override the top level; onDrift and catalogDir are top-level", () => {
		const config = one(
			{ drift: "open", baseUrl: CUSTOM },
			{ drift: "strict", onDrift: "warn", catalogDir: "public/catalogs/" },
		);
		assert.deepStrictEqual(only(config).target.changes, DriftPolicy.presets.open);
		assert.strictEqual(only(config).target.$id, `${CUSTOM}/okfit.json`);
		assert.strictEqual(config.onDrift, "warn");
		assert.strictEqual(config.catalogDir, "public/catalogs", "a trailing slash is trimmed");
	});

	it("resolves an entry's spelled-out drift over the config's own", () => {
		const config = one({ drift: { contract: "write" } }, { drift: "strict" });
		assert.deepStrictEqual(JSON.parse(JSON.stringify(only(config).target.changes)), {
			annotations: { added: "bump", changed: "bump", removed: "bump" },
			contract: "write",
		});
		const split = one({ drift: { annotations: { removed: "refuse" } } });
		assert.strictEqual(only(split).target.changes.annotations.removed, "refuse");
		assert.strictEqual(only(split).target.changes.annotations.changed, "write");
	});

	it("refuses the removed published key, naming its replacement", () => {
		refusedBy({ published: true }, {}, /schema "okfit" sets "published", which was removed: .*drift: "semantic"/);
		refusedBy({ published: false }, {}, /sets "published", which was removed/);
	});

	it("refuses the renamed allow preset, naming open", () => {
		refusedBy({ drift: "allow" }, {}, /schema "okfit" sets drift: "allow", which was renamed: write drift: "open"/);
		refusedBy({}, { drift: "allow" }, /the config sets drift: "allow", which was renamed/);
	});

	it("refuses an unknown action or rule key", () => {
		refusedBy({ drift: { contract: "maybe" } }, {}, /schema "okfit"/);
		refusedBy({ drift: { annotations: { lost: "refuse" } } }, {}, /schema "okfit"/);
	});

	it("forwards jsonSchema and rootAnnotations onto the target", () => {
		const schema = only(one({ jsonSchema: { onExcessProperty: "error" }, rootAnnotations: { title: "T" } }));
		assert.deepStrictEqual(schema.target.jsonSchema, { onExcessProperty: "error" });
		assert.deepStrictEqual(schema.target.rootAnnotations, { title: "T" });
	});

	it("trims a trailing slash on outputDir", () => {
		assert.strictEqual(only(one({}, { outputDir: "schemas/" })).target.path, "schemas/okfit.json");
	});
});

describe("defineConfig with a HostedSchema", () => {
	const hosted = HostedSchema.github({ repo: "o/r", path: "schemas", name: "okfit", versions: ["1.0", "1.1"] });

	it("derives target, frozen and catalog from the hosted identity, so $id equals hosted.$id", () => {
		const schema = only(
			SchemastoreConfig.defineConfig({
				name: "test",
				outputDir: "schemas",
				schemas: { okfit: { schema: Config, hosted, catalog } },
			}),
		);
		assert.strictEqual(schema.target.$id, hosted.$id);
		assert.strictEqual(schema.target.$id, `${CUSTOM}/1.1/okfit-1.1.json`);
		assert.strictEqual(schema.target.path, `schemas/${hosted.fileName}`);
		assert.strictEqual(schema.target.version, "1.1");
		assert.deepStrictEqual(schema.frozen, [
			{
				version: version("1.0"),
				path: "schemas/1.0/okfit-1.0.json",
				$id: hosted.idFor("1.0"),
				url: hosted.urlFor("1.0"),
			},
		]);
		assert.strictEqual(schema.catalog?.url, hosted.url);
	});

	it("ignores the config-level baseUrl default when hosted is given", () => {
		const schema = only(
			SchemastoreConfig.defineConfig({
				name: "test",
				outputDir: "s",
				baseUrl: "schemastore",
				schemas: { okfit: { schema: Config, hosted } },
			}),
		);
		assert.strictEqual(schema.target.$id, hosted.$id);
	});

	it("appendVersion: false flows from the identity into the target, the frozen files and the catalog", () => {
		const bare = HostedSchema.github({
			repo: "o/r",
			path: "schemas",
			name: "output",
			versions: ["5.2", "6.0"],
			appendVersion: false,
		});
		const schema = only(
			SchemastoreConfig.defineConfig({
				name: "test",
				outputDir: "schemas",
				schemas: { output: { schema: Config, hosted: bare, catalog } },
			}),
		);
		assert.strictEqual(schema.target.path, "schemas/6.0/output.json");
		assert.strictEqual(schema.target.$id, `${CUSTOM}/6.0/output.json`);
		assert.strictEqual(schema.frozen[0]?.path, "schemas/5.2/output.json");
		assert.strictEqual(schema.frozen[0]?.$id, `${CUSTOM}/5.2/output.json`);
		assert.deepStrictEqual(schema.catalog?.versions, {
			"5.2": `${CUSTOM}/5.2/output.json`,
			"6.0": `${CUSTOM}/6.0/output.json`,
		});
	});

	it("appendVersion is a hand-spelled entry field too, and is rejected beside hosted", () => {
		const schema = only(one({ baseUrl: CUSTOM, versions: ["1.0"], appendVersion: false }));
		assert.strictEqual(schema.target.path, "schemas/1.0/okfit.json");
		assert.throws(
			() => one({ appendVersion: false, layout: "flat", versions: ["1.0"], baseUrl: CUSTOM }),
			/"okfit".*appendVersion.*flat/,
		);
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					schemas: { okfit: { schema: Config, hosted, appendVersion: false } },
				}),
			/schema "okfit".*"appendVersion".*hosted/,
		);
	});

	it("rejects a key that differs from hosted.name", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					schemas: { other: { schema: Config, hosted } },
				}),
			/schema "other".*hosted.*"okfit"/,
		);
	});

	it("rejects an entry that spells baseUrl, versions, current or layout beside hosted", () => {
		for (const extra of [{ baseUrl: CUSTOM }, { versions: ["1.0"] }, { current: "1.0" }, { layout: "flat" as const }]) {
			assert.throws(
				() =>
					SchemastoreConfig.defineConfig({
						name: "test",
						outputDir: "s",
						schemas: { okfit: { schema: Config, hosted, ...extra } },
					}),
				/schema "okfit".*hosted/,
			);
		}
	});

	it("rejects a hosted that is not a HostedSchema", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					schemas: { okfit: { schema: Config, hosted: { name: "okfit" } as never } },
				}),
			/schema "okfit".*hosted/,
		);
	});
});

describe("defineConfig validation", () => {
	const rejects = (entry: Record<string, unknown>, top: Record<string, unknown>, pattern: RegExp) =>
		assert.throws(() => one(entry, top), pattern);

	it("rejects an empty schemas record", () => {
		assert.throws(
			() => SchemastoreConfig.defineConfig({ name: "test", outputDir: "schemas", schemas: {} }),
			/at least one schema/,
		);
	});

	it("rejects a missing or empty outputDir", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "",
					schemas: { okfit: { schema: Config, baseUrl: CUSTOM } },
				}),
			/outputDir/,
		);
	});

	it("rejects a key that is not a simple file base name", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					baseUrl: CUSTOM,
					schemas: { "a/b": { schema: Config } },
				}),
			/schema "a\/b".*simple file base name/,
		);
	});

	it("rejects an entry with no baseUrl anywhere", () => {
		assert.throws(
			() => SchemastoreConfig.defineConfig({ name: "test", outputDir: "s", schemas: { okfit: { schema: Config } } }),
			/"okfit".*baseUrl/,
		);
	});

	it("rejects a custom baseUrl that is not https", () => {
		rejects({ baseUrl: "http://x" }, {}, /"okfit".*https:\/\//);
		rejects({ baseUrl: "example.com" }, {}, /"okfit".*https:\/\//);
	});

	it("rejects an empty versions array, an invalid label and two spellings of one label", () => {
		rejects({ versions: [] }, {}, /"okfit".*versions.*empty/);
		rejects({ versions: ["nope!"] }, {}, /"okfit".*invalid version label "nope!"/);
		rejects({ versions: ["1.2", "1.2.0"] }, {}, /"okfit".*"1\.2".*"1\.2\.0"/);
	});

	it("rejects current without versions or not among them", () => {
		rejects({ current: "1.0" }, {}, /"okfit".*current.*versions/);
		rejects({ versions: ["1.0"], current: "1.1" }, {}, /"okfit".*current "1\.1".*versions/);
	});

	it("rejects layout under schemastore", () => {
		rejects({ versions: ["1.0"], layout: "versioned" }, {}, /"okfit".*layout.*schemastore/);
	});

	it("requires catalog under schemastore and a non-empty fileMatch", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					baseUrl: "schemastore",
					schemas: { okfit: { schema: Config } },
				}),
			/"okfit".*catalog.*schemastore/,
		);
		rejects({ catalog: { description: "d", fileMatch: [] } }, {}, /"okfit".*fileMatch/);
	});

	it("rejects an invalid drift tolerance and onDrift", () => {
		rejects({ drift: "loose" as never }, {}, /"okfit".*drift/);
		assert.throws(() => one({}, { onDrift: "ignore" as never }), /onDrift/);
	});

	it("rejects an invalid top-level drift tolerance", () => {
		assert.throws(
			() => one({}, { drift: "loose" as never }),
			/^defineConfig: Expected "open" \| "semantic" \| "strict" at \["drift"\]/,
		);
	});

	it("rejects an invalid layout", () => {
		rejects(
			{ baseUrl: CUSTOM, layout: "nested" as never },
			{},
			/"okfit".*Expected "flat" \| "versioned" at \["layout"\]/,
		);
	});

	it("rejects an empty catalogDir", () => {
		assert.throws(() => one({}, { catalogDir: "" }), /catalogDir/);
	});

	it("rejects catalogPath: the merged catalog's place is derived from catalogDir", () => {
		assert.throws(
			() => one({}, { catalogPath: "schemas/catalog.json" }),
			/^defineConfig: Expected no excess property at \["catalogPath"\]/,
		);
	});

	it("requires a name", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					outputDir: "s",
					baseUrl: CUSTOM,
					schemas: { okfit: { schema: Config } },
				} as never),
			/^defineConfig: name is required — the base name of this config's catalog slice \(<catalogDir>\/<name>\.json\)$/,
		);
	});

	it("rejects a name that is not a simple file base name", () => {
		for (const name of ["", "a/b", "a b", "a\\b", "tab\there"]) {
			assert.throws(() => one({}, { name }), /^defineConfig: name ".*" must be a simple file base name/, name);
		}
	});

	it("rejects a catalogDir that is outputDir, after lexical normalisation", () => {
		assert.throws(() => one({}, { catalogDir: "./schemas/" }), /catalogDir "\.\/schemas" must not be outputDir/);
	});

	it("rejects a catalogDir that is the merged catalog's own path", () => {
		for (const catalogDir of ["schemas/catalog.json", "./schemas/x/../catalog.json/"]) {
			assert.throws(
				() => one({}, { catalogDir }),
				/^defineConfig: catalogDir ".*" must not be the merged catalog's path/,
				catalogDir,
			);
		}
	});

	it("rejects a catalogDir a derived document sits in", () => {
		assert.throws(
			() => one({ baseUrl: CUSTOM, versions: ["1.0"], layout: "versioned" }, { catalogDir: "schemas/1.0" }),
			/output path "schemas\/1\.0\/okfit-1\.0\.json" sits in catalogDir/,
		);
	});

	it("rejects an untyped schema entry", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					baseUrl: CUSTOM,
					schemas: { okfit: null as never },
				}),
			/"okfit" Expected object/,
		);
	});

	it("rejects an invalid catalog block", () => {
		rejects({ catalog: { description: "d" } as never }, {}, /"okfit".*Missing key at \["catalog"\]\["fileMatch"\]/);
	});

	it("rejects a merged catalog colliding with a derived file, after lexical normalisation", () => {
		// A schema keyed `catalog` in the flat layout derives `schemas/catalog.json`,
		// which is exactly where the merged catalog lands under the default catalogDir.
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "schemas",
					baseUrl: CUSTOM,
					schemas: { catalog: { schema: Config } },
				}),
			/output path "schemas\/catalogs\/\.\.\/catalog\.json" is declared twice/,
		);
	});

	it("rejects two entries deriving one file (mixed layouts)", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					baseUrl: CUSTOM,
					schemas: {
						okfit: { schema: Config, versions: ["1.0"], layout: "flat" },
						"okfit-1.0": { schema: Config },
					},
				}),
			/output path "s\/okfit-1\.0\.json" is declared twice/,
		);
	});

	it("rejects a baseUrl that is not a string", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					baseUrl: null as never,
					schemas: { okfit: { schema: Config, catalog } },
				}),
			/^defineConfig: Expected string at \["baseUrl"\]/,
		);
		rejects({ baseUrl: 5 as never }, {}, /"okfit".*Expected string at \["baseUrl"\]/);
	});

	it("rejects a versions that is not an array", () => {
		rejects({ versions: "1.0" as never }, {}, /"okfit".*Expected array at \["versions"\]/);
	});

	it("rejects a version label that is not a string", () => {
		rejects({ versions: [1.0] as never }, {}, /"okfit".*Expected string at \["versions"\]\[0\]/);
	});

	it("rejects a current that is not a string", () => {
		rejects({ versions: ["1.0"], current: 1 as never }, {}, /"okfit".*Expected string at \["current"\]/);
	});

	it("rejects a drift that is neither a preset nor rules", () => {
		rejects({ drift: "loose" as never }, {}, /"okfit".*\["drift"\]/);
	});

	it("rejects a schema that is not an Effect Schema", () => {
		rejects({ schema: {} as never }, {}, /"okfit".*Expected an Effect Schema at \["schema"\]/);
	});

	it("rejects an unknown key at the top level and on an entry, naming it", () => {
		assert.throws(
			() => one({}, { outputDirectory: "x" }),
			/^defineConfig: Expected no excess property at \["outputDirectory"\]/,
		);
		rejects({ versons: ["1.0"] }, {}, /"okfit".*Expected no excess property at \["versons"\]/);
	});

	it("reports every issue on an entry at once", () => {
		rejects({ current: 1 as never, layout: "nested" as never }, {}, /\["current"\].*\["layout"\]/);
	});

	it("rejects a non-object defineConfig input", () => {
		assert.throws(() => SchemastoreConfig.defineConfig(null as never), /^defineConfig: Expected object/);
	});

	it("treats an explicitly undefined optional key as absent, at the top level and on an entry", () => {
		// A plain-JS config (or one compiled without exactOptionalPropertyTypes)
		// computes optionals conditionally; `x: cond ? v : undefined` must read
		// as omitted, as the hand guards this decode replaced treated it.
		const schema = only(
			SchemastoreConfig.defineConfig({
				name: "test",
				outputDir: "schemas",
				baseUrl: CUSTOM,
				drift: undefined,
				catalogDir: undefined,
				schemas: {
					okfit: { schema: Config, versions: undefined, current: undefined, published: undefined, catalog: undefined },
				},
			} as never),
		);
		assert.strictEqual(schema.target.$id, `${CUSTOM}/okfit.json`);
		assert.isUndefined(schema.catalog);
		assert.deepStrictEqual(schema.target.changes, DriftPolicy.presets.semantic);
	});

	it("names the offending schema for a hand-spelled entry with a bad label, not a hosted field it never wrote", () => {
		rejects({ versions: ["nope!"] }, {}, /^defineConfig: schema "okfit" has an invalid version label "nope!"/);
	});

	it("never throws a raw TypeError on malformed input", () => {
		const cases: ReadonlyArray<() => unknown> = [
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "s",
					baseUrl: null as never,
					schemas: { okfit: { schema: Config, catalog } },
				}),
			() => one({ baseUrl: 5 as never }),
			() => one({ versions: "1.0" as never }),
			() => one({ versions: [1.0] as never }),
			() => one({ versions: ["1.0"], current: 1 as never }),
			() => one({ published: "yes" as never }),
			() => one({ drift: { contract: 5 } as never }),
			() => one({ schema: {} as never }),
			() => SchemastoreConfig.defineConfig(null as never),
		];
		for (const run of cases) {
			assert.throws(run, Error, /^defineConfig: /);
			try {
				run();
				assert.fail("expected a throw");
			} catch (error) {
				assert.notInstanceOf(error, TypeError);
			}
		}
	});
});

describe("defineConfig catalog display name", () => {
	const reposets = HostedSchema.github({
		repo: "o/r",
		path: "schemas",
		name: "config",
		versions: ["3.0"],
		appendVersion: false,
	});

	it("names the catalog entry by catalog.name while the key keeps naming the file, $id and URLs", () => {
		const schema = only(
			SchemastoreConfig.defineConfig({
				name: "test",
				outputDir: "schemas",
				schemas: {
					config: {
						schema: Config,
						hosted: reposets,
						catalog: { name: "reposets.config.toml", description: "d", fileMatch: ["reposets.config.toml"] },
					},
				},
			}),
		);
		assert.strictEqual(schema.name, "config");
		assert.strictEqual(schema.catalog?.name, "reposets.config.toml");
		assert.strictEqual(schema.catalog?.url, `${CUSTOM}/3.0/config.json`);
		assert.deepStrictEqual(schema.catalog?.versions, { "3.0": `${CUSTOM}/3.0/config.json` });
		assert.strictEqual(schema.target.path, "schemas/3.0/config.json");
		assert.strictEqual(schema.target.$id, `${CUSTOM}/3.0/config.json`);
	});

	it("defaults the catalog name to the key, leaving an existing config's entry unchanged", () => {
		const schema = only(one({ versions: ["1.0"] }));
		assert.isDefined(schema.catalog);
		assert.deepStrictEqual(Schema.encodeSync(CatalogEntry.CatalogEntry)(schema.catalog), {
			name: "okfit",
			description: "okfit config",
			fileMatch: ["okfit.toml"],
			url: "https://www.schemastore.org/okfit-1.0.json",
			versions: { "1.0": "https://www.schemastore.org/okfit-1.0.json" },
		});
	});

	it("drops an undefined catalog.name as omitted, and rejects an empty one", () => {
		assert.strictEqual(only(one({ catalog: { ...catalog, name: undefined } })).catalog?.name, "okfit");
		assert.throws(
			() => one({ catalog: { ...catalog, name: "" } }),
			/^defineConfig: schema "okfit" .*\["catalog"\]\["name"\]/,
		);
	});

	it("rejects two schemas resolving to one catalog name, naming both keys", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "schemas",
					baseUrl: CUSTOM,
					schemas: {
						config: { schema: Config, catalog: { ...catalog, name: "tool.toml" } },
						credentials: { schema: Config, catalog: { ...catalog, name: "tool.toml" } },
					},
				}),
			/^defineConfig: schemas "config" and "credentials" both name their catalog entry "tool\.toml"$/,
		);
	});

	it("rejects a catalog name equal to another schema's key-derived default", () => {
		assert.throws(
			() =>
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "schemas",
					baseUrl: CUSTOM,
					schemas: {
						config: { schema: Config, catalog },
						credentials: { schema: Config, catalog: { ...catalog, name: "config" } },
					},
				}),
			/^defineConfig: schemas "config" and "credentials" both name their catalog entry "config"$/,
		);
	});

	it("allows a schema's catalog name to equal its own key, and an uncataloged key to be reused as a name", () => {
		const config = SchemastoreConfig.defineConfig({
			name: "test",
			outputDir: "schemas",
			baseUrl: CUSTOM,
			schemas: {
				config: { schema: Config, catalog: { ...catalog, name: "config" } },
				credentials: { schema: Config },
				other: { schema: Config, catalog: { ...catalog, name: "credentials" } },
			},
		});
		assert.deepStrictEqual(
			config.schemas.map((s) => s.catalog?.name),
			["config", undefined, "credentials"],
		);
	});
});

describe("isSchemastoreConfig", () => {
	it("rejects unbranded values", () => {
		assert.isFalse(SchemastoreConfig.isSchemastoreConfig({ schemas: [] }));
		assert.isFalse(SchemastoreConfig.isSchemastoreConfig(null));
	});
});
