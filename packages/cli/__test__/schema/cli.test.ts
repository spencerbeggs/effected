import { assert, describe, it } from "@effect/vitest";
import { RunReport } from "@effected/engine/schema";
import type * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import * as CatalogEntry from "@effected/schemastore/CatalogEntry";
import type * as HostedSchema from "@effected/schemastore/HostedSchema";
import * as InstanceValidator from "@effected/schemastore/InstanceValidator";
import * as SchemastoreConfig from "@effected/schemastore/SchemastoreConfig";
import * as SchemastoreVersion from "@effected/schemastore/SchemastoreVersion";
import * as SchemaValidator from "@effected/schemastore/SchemaValidator";
import * as StoreDocument from "@effected/schemastore/StoreDocument";
import { Effect, PlatformError, Result, Schema } from "effect";
import { CLI_VERSION } from "../../src/version.js";
import {
	BASIC_ID,
	BASIC_PATH,
	CATALOG_PATH,
	CONFIG_PATH,
	Config,
	SLICE_PATH,
	Wider,
	basicConfig,
	depsFor,
	emitted,
	runCli,
} from "./harness.js";

// The document on disk was generated from the wider contract, so regenerating from `Config` is a contract change at a
// pinned version, which the default semantic rules hold to a bump.
const driftedSeed: MemoryFileSystem.Seed = { [CONFIG_PATH]: "", [BASIC_PATH]: emitted(Wider, BASIC_ID) };

const rejectEverything = SchemaValidator.layerTest({
	validate: () =>
		Effect.succeed([SchemaValidator.ValidationFinding.make({ path: "/type", message: "rejected", keyword: "type" })]),
});

const catalogEntryOf = (config: SchemastoreConfig.SchemastoreConfig): CatalogEntry.CatalogEntry => {
	const entry = config.schemas[0]?.catalog;
	assert.isDefined(entry, "the basic config always declares a catalog entry");
	return entry;
};

// The fresh-volume seed plus the exact documents a `build` writes, so a `check` over it is clean.
const builtSeed: MemoryFileSystem.Seed = {
	[CONFIG_PATH]: "",
	[BASIC_PATH]: emitted(Config, BASIC_ID),
	[SLICE_PATH]: `${JSON.stringify([Schema.encodeSync(CatalogEntry.CatalogEntry)(catalogEntryOf(basicConfig()))])}\n`,
	[CATALOG_PATH]: `${JSON.stringify([Schema.encodeSync(CatalogEntry.CatalogEntry)(catalogEntryOf(basicConfig()))])}\n`,
};

const deps = depsFor(basicConfig());
const schema = (...args: ReadonlyArray<string>) => ["schema", ...args];
const report = (err: ReadonlyArray<string>) => err.join("\n");
/** Whether one line holds every part, in any column: the report aligns its cells, so the gaps between them vary. */
const has = (lines: ReadonlyArray<string>, ...parts: ReadonlyArray<string>) =>
	lines.some((line) => parts.every((part) => line.includes(part)));
const text = (lines: ReadonlyArray<string>) => lines.join("\n");
// The report shows paths relative to the working directory.
const BASIC = BASIC_PATH.replace("/repo/", "");
const SLICE = SLICE_PATH.replace("/repo/", "");
const CATALOG = CATALOG_PATH.replace("/repo/", "");

// A HostedSchema from another copy of the package: the brand and its own stamp, and none of this copy's methods.
const foreignHosted = (version: string) =>
	Object.defineProperties(
		{ name: "app", baseUrl: "https://example.com/schemas" },
		{
			[Symbol.for("@effected/schemastore/HostedSchema")]: { value: true },
			[Symbol.for("@effected/schemastore/version")]: { value: version },
		},
	) as HostedSchema.HostedSchema;

const foreignConfig = SchemastoreConfig.defineConfig({
	name: "test",
	outputDir: "schemas",
	schemas: { app: { schema: Config, hosted: foreignHosted("0.0.1") } },
});

describe("effected schema", () => {
	it.effect("the built schemastore carries a real version, or the mismatch tests below prove nothing", () =>
		Effect.sync(() => assert.notStrictEqual(SchemastoreVersion.current, "0.0.0")),
	);

	it.effect("check on a fresh volume reports what build would write and fails stale at exit 1", () =>
		Effect.gen(function* () {
			const { code, out, err, volume } = yield* runCli(schema("check"), { deps, seed: { [CONFIG_PATH]: "" } });
			assert.strictEqual(code, 1);
			assert.match(report(err), /^✗ StaleError: 3 document\(s\) are stale; run `effected schema build`/m);
			assert.isTrue(has(out, "✗ basic", "1.0", "created", "would write", BASIC), text(out));
			assert.isTrue(has(out, "✗ slice", "1 entry", "would write", SLICE), text(out));
			assert.isTrue(has(out, "✗ merged", "1 entry from 1 slice", "would write", CATALOG), text(out));
			assert.include(out, "run: effected schema build");
			assert.match(out.at(-1) ?? "", /^✗ stale in [\d.]+m?s: 1 would write, 2 catalog documents would write$/);
			assert.isFalse(volume.has(BASIC_PATH), "check never writes");
		}),
	);

	it.effect("check over the exact generated documents exits 0", () =>
		Effect.gen(function* () {
			const { code, out } = yield* runCli(schema("check"), { deps, seed: builtSeed });
			assert.strictEqual(code, 0);
			assert.include(out, "schemas  (1 unchanged)");
			assert.include(out, "catalog  (2 unchanged)");
			assert.match(out.at(-1) ?? "", /^✓ current in [\d.]+m?s: 1 unchanged$/);
		}),
	);

	it.effect("check with only a stale merged catalog fails stale at exit 1", () =>
		Effect.gen(function* () {
			const { code, out, err } = yield* runCli(schema("check"), {
				deps,
				seed: { ...builtSeed, [CATALOG_PATH]: '{"name":"basic","description":"old"}\n' },
			});
			assert.strictEqual(code, 1);
			assert.include(report(err), "1 document(s) are stale");
			assert.include(out, "schemas  (1 unchanged)");
			assert.include(out, "catalog  (1 unchanged)");
			assert.isTrue(has(out, "✗ merged", "would write", CATALOG), text(out));
		}),
	);

	it.effect("build over the exact generated documents changes nothing and exits 0", () =>
		Effect.gen(function* () {
			const { code, out } = yield* runCli(schema("build"), { deps, seed: builtSeed });
			assert.strictEqual(code, 0);
			assert.include(out, "schemas  (1 unchanged)");
			assert.match(out.at(-1) ?? "", /^✓ built 1 schema in [\d.]+m?s: 1 unchanged$/);
		}),
	);

	it.effect("build with an explicit config path resolves a relative outputDir against the config's directory", () =>
		Effect.gen(function* () {
			const { code, out, volume } = yield* runCli(schema("build", "lib/schemastore.config.ts"), {
				deps: depsFor(basicConfig({ outputDir: "schemas" })),
				seed: { "/repo/lib/schemastore.config.ts": "" },
			});
			assert.strictEqual(code, 0);
			assert.isTrue(volume.has("/repo/lib/schemas/basic-1.0.json"));
			assert.isTrue(volume.has("/repo/lib/schemas/catalogs/test.json"));
			assert.isTrue(volume.has("/repo/lib/schemas/catalog.json"));
			assert.isTrue(has(out, "✓ basic", "created", "written", "lib/schemas/basic-1.0.json"), text(out));
		}),
	);

	it.effect("no config exits 2 and names the file names, where it looked and an example", () =>
		Effect.gen(function* () {
			const { code, out, err } = yield* runCli(schema("build"), { deps, seed: { "/repo/.keep": "" } });
			assert.strictEqual(code, 2);
			assert.deepStrictEqual(out, []);
			const text = report(err);
			assert.match(text, /^✗ /m);
			assert.include(text, "schemastore.config.ts");
			assert.include(text, "schemastore.config.mjs");
			assert.include(text, "/repo", "where it looked");
			assert.include(text, "effected schema build lib/schemastore.config.ts", "an example using a path");
		}),
	);

	it.effect("an explicit path that is not there says so, rather than listing file names to look for", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("build", "nope.ts"), { deps, seed: { "/repo/.keep": "" } });
			assert.strictEqual(code, 2);
			const text = report(err);
			assert.include(text, "/repo/nope.ts does not exist");
			assert.notInclude(text, "Looked for");
			assert.notInclude(text, "schemastore.config.mjs");
		}),
	);

	it.effect("validate's example puts the payload first, since the first positional is the payload", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("validate", "payload.json"), {
				deps,
				// A `$schema` that is not a file, so resolving it needs a config, and there is none.
				seed: { "/repo/payload.json": `${JSON.stringify({ $schema: BASIC_ID, name: "x" })}\n` },
			});
			assert.strictEqual(code, 2);
			assert.include(report(err), "effected schema validate payload.json lib/schemastore.config.ts");
		}),
	);

	it.effect("the example names the command that was run", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("check"), { deps, seed: { "/repo/.keep": "" } });
			assert.strictEqual(code, 2);
			assert.include(report(err), "effected schema check lib/schemastore.config.ts");
		}),
	);

	it.effect("a config module that throws exits 2, with the first stack line in the message alone", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("build"), {
				deps: depsFor(basicConfig(), { importModule: () => Promise.reject(new Error("boom\n    at somewhere")) }),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 2);
			assert.include(report(err), "boom");
			assert.notInclude(report(err), "at somewhere");
		}),
	);

	it.effect("--log-level debug keeps the whole load failure, its stack included, on stderr", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli([...schema("build"), "--log-level", "debug"], {
				deps: depsFor(basicConfig(), { importModule: () => Promise.reject(new Error("boom\n    at somewhere")) }),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 2);
			assert.include(report(err), "the schemastore config failed to load: ");
			assert.include(report(err), "at somewhere");
		}),
	);

	it.effect("a version mismatch exits 2 naming both versions, and writes nothing", () =>
		Effect.gen(function* () {
			const { code, out, err, volume } = yield* runCli(schema("build"), {
				deps: depsFor(foreignConfig),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 2);
			assert.deepStrictEqual(out, []);
			assert.include(report(err), SchemastoreVersion.current);
			assert.include(report(err), "0.0.1");
			assert.deepStrictEqual(volume.paths(), [CONFIG_PATH]);
		}),
	);

	it.effect("--ignore-version-mismatch warns on stderr and proceeds", () =>
		Effect.gen(function* () {
			const { code, out, err, volume } = yield* runCli(schema("build", "--ignore-version-mismatch"), {
				deps: depsFor(foreignConfig),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 0, report(err));
			const warning = err.find((line) => line.includes("0.0.1"));
			assert.isDefined(warning, report(err));
			assert.include(warning, SchemastoreVersion.current);
			assert.isTrue(volume.paths().length > 1, "it wrote");
			assert.notInclude(out.join("\n"), "0.0.1", "the warning stays off stdout");
		}),
	);

	it.effect("--agent --ignore-version-mismatch carries the mismatch in the stdout document", () =>
		Effect.gen(function* () {
			const { code, stdoutCalls } = yield* runCli(schema("build", "--agent", "--ignore-version-mismatch"), {
				deps: depsFor(foreignConfig),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 0);
			assert.lengthOf(stdoutCalls, 1);
			const parsed = JSON.parse(stdoutCalls[0] as string) as {
				versionMismatch?: { tool: string; found: ReadonlyArray<{ version: string }>; message: string };
			};
			assert.strictEqual(parsed.versionMismatch?.tool, SchemastoreVersion.current);
			assert.strictEqual(parsed.versionMismatch?.found[0]?.version, "0.0.1");
			assert.include(parsed.versionMismatch?.message ?? "", "0.0.1");
			// The document is still the report's.
			assert.strictEqual(Schema.decodeUnknownSync(RunReport.Json)(JSON.parse(stdoutCalls[0] as string)).mode, "build");
		}),
	);

	it.effect("--format=json with no mismatch has no versionMismatch key", () =>
		Effect.gen(function* () {
			const { stdoutCalls } = yield* runCli(schema("check", "--format=json"), { deps, seed: builtSeed });
			assert.isFalse("versionMismatch" in (JSON.parse(stdoutCalls[0] as string) as object));
		}),
	);

	it.effect("--ignore-version-mismatch warns before the walk, so a run that later fails still shows it", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("build", "--ignore-version-mismatch"), {
				deps: depsFor(foreignConfig, {
					validator: SchemaValidator.layerTest({
						validate: () =>
							Effect.fail(new SchemaValidator.SchemaValidatorError({ cause: new Error("engine exploded") })),
					}),
				}),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 3);
			const warning = err.findIndex((line) => line.includes("0.0.1"));
			const failure = err.findIndex((line) => line.startsWith("✗ "));
			assert.isAtLeast(warning, 0, report(err));
			assert.isBelow(warning, failure, report(err));
		}),
	);

	it.effect("build refuses a contract change that needs a bump under onDrift error: exit 1, file unchanged", () =>
		Effect.gen(function* () {
			const { code, out, err, volume } = yield* runCli(schema("build"), { deps, seed: driftedSeed });
			assert.strictEqual(code, 1);
			assert.match(
				report(err),
				/^✗ DriftError: 1 schema\(s\) changed in a way their rules do not let write; nothing was written\.$/m,
			);
			assert.include(report(err), `${BASIC_ID}: contract at 1.0 needs a version bump → suggest 1.1`);
			assert.include(report(err), "--force");
			assert.match(report(err), /^in: .*effected\.cli\.SchemaExecute\.execute/m);
			assert.strictEqual(volume.text(BASIC_PATH), emitted(Wider, BASIC_ID));
			assert.isTrue(has(out, "✗ basic", "contract", "drift", "needs a version bump, suggest 1.1"), text(out));
			assert.isTrue(has(out, "error", BASIC, "basic: contract change at 1.0, needs a version bump"), text(out));
			assert.include(out, "bump the version, or pass --allow=contract");
		}),
	);

	it.effect("--on-drift=warn writes the drifted schema, exits 0 and warns in the report", () =>
		Effect.gen(function* () {
			const { code, out, volume } = yield* runCli(schema("build", "--on-drift=warn"), { deps, seed: driftedSeed });
			assert.strictEqual(code, 0);
			assert.strictEqual(volume.text(BASIC_PATH), emitted(Config, BASIC_ID));
			assert.isTrue(has(out, "✓ basic", "contract", "written", BASIC), text(out));
			assert.isTrue(has(out, "warn", BASIC, "basic: contract drift written under --on-drift=warn"), text(out));
			assert.match(out.at(-1) ?? "", /^⚠ built 1 schema in [\d.]+m?s: 1 written$/);
		}),
	);

	it.effect(
		"check refuses a bump-needing contract change like build and holds the catalog rather than would-write",
		() =>
			Effect.gen(function* () {
				const { code, out, volume } = yield* runCli(schema("check"), { deps, seed: driftedSeed });
				assert.strictEqual(code, 1);
				assert.strictEqual(volume.text(BASIC_PATH), emitted(Wider, BASIC_ID));
				assert.isFalse(volume.has(CATALOG_PATH), "check never writes");
				assert.isTrue(has(out, "merged", "held", CATALOG), text(out));
				assert.isFalse(has(out, "would write"), text(out));
			}),
	);

	it.effect("check --on-drift=warn writes nothing, says what a build would write, and still fails stale", () =>
		Effect.gen(function* () {
			const { code, out, err, volume } = yield* runCli(schema("check", "--on-drift=warn"), { deps, seed: driftedSeed });
			assert.strictEqual(code, 1);
			assert.include(report(err), "StaleError");
			assert.strictEqual(volume.text(BASIC_PATH), emitted(Wider, BASIC_ID), "check never writes");
			assert.isTrue(has(out, "✗ basic", "contract", "would write", BASIC), text(out));
			assert.isTrue(has(out, "✗ merged", "would write", CATALOG), text(out));
			assert.isTrue(has(out, "warn", BASIC, "basic: contract drift would write under --on-drift=warn"), text(out));
			// The document, its catalog slice and the merged catalog: everything a build would write is counted.
			assert.include(report(err), "3 document(s) are stale");
			assert.include(out, "run: effected schema build");
		}),
	);

	it.effect("check --on-drift=warn fails stale when a drifted document is all a build would write", () =>
		Effect.gen(function* () {
			// A build puts the catalog in place, then the document alone goes back to its predecessor.
			const built = yield* runCli(schema("build"), { deps, seed: { [CONFIG_PATH]: "" } });
			const seed = {
				...Object.fromEntries(built.volume.paths().map((path) => [path, built.volume.text(path) ?? ""])),
				...driftedSeed,
			};
			const { code, out, err } = yield* runCli(schema("check", "--on-drift=warn"), { deps, seed });
			assert.isFalse(has(out, "✗ merged"), text(out));
			assert.isTrue(has(out, "✗ basic", "contract", "would write", BASIC), text(out));
			assert.strictEqual(code, 1, text(out));
			assert.include(report(err), "1 document(s) are stale");
			assert.match(out.at(-1) ?? "", /^✗ stale in [\d.]+m?s: 1 would write$/);
		}),
	);

	it.effect("--force rewrites the pinned document and warns about it in today's words", () =>
		Effect.gen(function* () {
			const { code, out, err, volume } = yield* runCli(schema("build", "--force"), { deps, seed: driftedSeed });
			assert.strictEqual(code, 0);
			assert.strictEqual(volume.text(BASIC_PATH), emitted(Config, BASIC_ID));
			assert.match(out.at(-1) ?? "", /^✓ built 1 schema in [\d.]+m?s: 1 written$/);
			assert.isTrue(
				err.some((line) =>
					line.includes(
						"--force: every change writes this run; a hosted document may be rewritten in place, which breaks every consumer pinned to its URL.",
					),
				),
				report(err),
			);
		}),
	);

	for (const command of ["build", "check"]) {
		it.effect(`${command} --force with --drift=strict is a usage error (exit 64) and writes nothing`, () =>
			Effect.gen(function* () {
				const { code, err, volume } = yield* runCli(schema(command, "--force", "--drift=strict"), {
					deps,
					seed: driftedSeed,
				});
				assert.strictEqual(code, 64);
				assert.include(report(err), "--force conflicts with --drift=strict");
				assert.strictEqual(volume.text(BASIC_PATH), emitted(Wider, BASIC_ID), "nothing written");
			}),
		);
	}

	it.effect("--force with --drift=open is accepted (redundant, not conflicting)", () =>
		Effect.gen(function* () {
			const { code, volume } = yield* runCli(schema("build", "--force", "--drift=open"), { deps, seed: driftedSeed });
			assert.strictEqual(code, 0);
			assert.strictEqual(volume.text(BASIC_PATH), emitted(Config, BASIC_ID));
		}),
	);

	it.effect("a gate failure exits 1 even under --on-drift=warn, writing nothing", () =>
		Effect.gen(function* () {
			const { code, out, err, volume } = yield* runCli(schema("build", "--on-drift=warn"), {
				deps: depsFor(basicConfig(), { validator: rejectEverything }),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 1);
			assert.include(report(err), "GateError: 1 schema(s) failed");
			assert.isFalse(volume.has(BASIC_PATH));
			assert.isFalse(volume.has(CATALOG_PATH));
			assert.isTrue(has(out, "✗ basic", "gate failed", BASIC, "1 blocking finding"), text(out));
			assert.isTrue(has(out, "error", BASIC, "type", 'basic at "/type": rejected'), text(out));
		}),
	);

	it.effect("a stale check prints the diff on stdout under --verbose, and none without it", () =>
		Effect.gen(function* () {
			const plain = yield* runCli(schema("check", "--on-drift=warn"), { deps, seed: driftedSeed });
			assert.isFalse(has(plain.out, "@@"), text(plain.out));
			const { code, out } = yield* runCli(schema("check", "--on-drift=warn", "--verbose"), { deps, seed: driftedSeed });
			assert.strictEqual(code, 1);
			assert.include(out, `@@ ${BASIC} @@`);
			assert.isTrue(
				out.some((line) => line.startsWith("-") && line.includes("extra")),
				out.join("\n"),
			);
			// The verdict closes the report, below every diff.
			assert.match(out.at(-1) ?? "", /^✗ stale in [\d.]+m?s: /);
		}),
	);

	it.effect("--quiet on a clean run prints the verdict alone", () =>
		Effect.gen(function* () {
			for (const command of ["build", "check"]) {
				const { code, out } = yield* runCli(schema(command, "--quiet"), { deps, seed: builtSeed });
				assert.strictEqual(code, 0);
				assert.lengthOf(out, 1, text(out));
				assert.match(out[0] ?? "", /^✓ (built 1 schema|current) in [\d.]+m?s: 1 unchanged$/);
			}
		}),
	);

	it.effect("--quiet on a drift keeps the error and the verdict, and drops the rows", () =>
		Effect.gen(function* () {
			const { code, out } = yield* runCli(schema("check", "--quiet"), { deps, seed: driftedSeed });
			assert.strictEqual(code, 1);
			assert.isFalse(has(out, "✗ basic"), text(out));
			assert.isTrue(has(out, "error", BASIC, "basic: contract change at 1.0"), text(out));
			assert.match(out.at(-1) ?? "", /^✗ drift in [\d.]+m?s: 1 drift$/);
		}),
	);

	it.effect("--verbose adds the drift policy and each schema's rules", () =>
		Effect.gen(function* () {
			const { code, out } = yield* runCli(schema("build", "--verbose", "--drift=strict"), { deps, seed: builtSeed });
			assert.strictEqual(code, 0);
			assert.isTrue(has(out, "drift", "strict (flag)"), text(out));
			assert.isTrue(has(out, "on-drift", "error"), text(out));
			assert.isTrue(has(out, "basic", "strict"), text(out));
			const plain = yield* runCli(schema("build", "--drift=strict"), { deps, seed: builtSeed });
			assert.isFalse(has(plain.out, "on-drift"), text(plain.out));
		}),
	);

	for (const command of ["build", "check"]) {
		it.effect(`${command} --quiet --verbose is a usage error (exit 64) and writes nothing`, () =>
			Effect.gen(function* () {
				const { code, out, err, volume } = yield* runCli(schema(command, "--quiet", "--verbose"), {
					deps,
					seed: { [CONFIG_PATH]: "" },
				});
				assert.strictEqual(code, 64);
				assert.deepStrictEqual(out, []);
				assert.include(report(err), "ConflictingLevelError");
				assert.deepStrictEqual(volume.paths(), [CONFIG_PATH]);
			}),
		);
	}

	it.effect("--format=json stdout parses as RunReport with nothing else on stdout", () =>
		Effect.gen(function* () {
			const { code, stdoutCalls, err } = yield* runCli(schema("check", "--format=json"), {
				deps,
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 1);
			assert.lengthOf(stdoutCalls, 1);
			const parsed = Schema.decodeUnknownSync(RunReport.Json)(JSON.parse(stdoutCalls[0] as string));
			assert.strictEqual(parsed.mode, "check");
			assert.strictEqual(parsed.schemas[0]?.outcome, "would-write");
			assert.isTrue(has(err, "basic", "created", "would write", BASIC), report(err));
		}),
	);

	// The document on disk documents its property; the config no longer does. Semantic tolerance writes that freely,
	// and the report names every annotation it would replace.
	const describedSeed: MemoryFileSystem.Seed = {
		...builtSeed,
		[BASIC_PATH]: emitted(
			Schema.Struct({ name: Schema.String.annotate({ title: "Name", description: "The name" }) }),
			BASIC_ID,
		),
	};

	it.effect("an annotation-only check --verbose lists each lost annotation in the schema's changes block", () =>
		Effect.gen(function* () {
			const { code, out } = yield* runCli(schema("check", "--verbose"), { deps, seed: describedSeed });
			assert.strictEqual(code, 1, "a would-write is stale, as before");
			assert.isTrue(has(out, "✗ basic", "annotations", "would write", BASIC), text(out));
			const at = out.indexOf("basic changes");
			assert.isAtLeast(at, 0, text(out));
			assert.isTrue(has(out.slice(at + 1, at + 2), "removed", "title", "annotation", "/properties/name/title"));
			assert.isTrue(
				has(out.slice(at + 2, at + 3), "removed", "description", "annotation", "/properties/name/description"),
				text(out),
			);
		}),
	);

	it.effect("--format=json carries the keyword changes on the schema", () =>
		Effect.gen(function* () {
			const { stdoutCalls } = yield* runCli(schema("check", "--format=json"), { deps, seed: describedSeed });
			const document = JSON.parse(stdoutCalls[0] as string);
			assert.deepStrictEqual(document.schemas[0].changes, {
				entries: [
					{ path: "/properties/name/title", keyword: "title", kind: "annotation", change: "removed" },
					{ path: "/properties/name/description", keyword: "description", kind: "annotation", change: "removed" },
				],
				total: 2,
				annotationEdits: ["removed"],
			});
		}),
	);

	it.effect("--format=json keeps stdout to one document even with a warning in play", () =>
		Effect.gen(function* () {
			const { stdoutCalls, err } = yield* runCli(schema("check", "--format=json", "--force"), {
				deps,
				seed: driftedSeed,
			});
			assert.lengthOf(stdoutCalls, 1);
			const parsed = JSON.parse(stdoutCalls[0] as string) as { drift: { override?: { drift?: string } } };
			assert.strictEqual(parsed.drift.override?.drift, "open");
			assert.isTrue(
				err.some((line) => line.includes("--force") && line.includes("would be rewritten")),
				report(err),
			);
		}),
	);

	it.effect("appends the markdown summary when GITHUB_STEP_SUMMARY is set", () =>
		Effect.gen(function* () {
			const { volume } = yield* runCli(schema("check"), {
				deps,
				seed: { [CONFIG_PATH]: "" },
				env: { GITHUB_STEP_SUMMARY: "/summary.md" },
			});
			assert.include(volume.text("/summary.md") ?? "", "### effected schema check");
		}),
	);

	it.effect("a summary that cannot be written warns with its reason on stderr, and the run goes on", () =>
		Effect.gen(function* () {
			const { code, err, out } = yield* runCli(schema("check"), {
				deps,
				// The parent is a file, so the volume refuses the summary's path by itself.
				seed: { [CONFIG_PATH]: "", "/summary": "a file" },
				env: { GITHUB_STEP_SUMMARY: "/summary/step.md" },
			});
			assert.strictEqual(code, 1, "the check's own verdict: the document does not exist yet");
			const warning = "StepSummary.append: could not update GITHUB_STEP_SUMMARY: ";
			const line = err.find((entry) => entry.startsWith(warning));
			assert.isDefined(line, report(err));
			assert.match(line ?? "", /ENOTDIR|not a directory/i);
			assert.notInclude(report(out), "GITHUB_STEP_SUMMARY");
		}),
	);

	it.effect("writes no summary when GITHUB_STEP_SUMMARY is unset", () =>
		Effect.gen(function* () {
			const { volume } = yield* runCli(schema("check"), { deps, seed: { [CONFIG_PATH]: "" } });
			assert.deepStrictEqual(volume.paths(), [CONFIG_PATH], "check wrote nothing at all, a summary included");
		}),
	);

	it.effect("the config's own onDrift is honoured when no flag overrides it", () =>
		Effect.gen(function* () {
			const { code, out } = yield* runCli(schema("build"), {
				deps: depsFor(basicConfig({ onDrift: "warn" })),
				seed: driftedSeed,
			});
			assert.strictEqual(code, 0);
			assert.isTrue(has(out, "warn", "basic: contract drift written under --on-drift=warn"), text(out));
		}),
	);

	it.effect("a missing frozen version exits 1, writing nothing", () =>
		Effect.gen(function* () {
			const { code, err, volume } = yield* runCli(schema("build"), {
				deps: depsFor(basicConfig({ versions: ["0.9", "1.0"] })),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 1);
			assert.include(report(err), "FrozenVersionMissingError");
			assert.include(report(err), "/repo/schemas/basic-0.9.json");
			assert.isFalse(volume.has(BASIC_PATH), "nothing is written before the frozen check clears");
		}),
	);

	it.effect("a frozen file whose $id disagrees with its URL exits 1, writing nothing", () =>
		Effect.gen(function* () {
			const { code, err, volume } = yield* runCli(schema("build"), {
				deps: depsFor(basicConfig({ versions: ["0.9", "1.0"] })),
				seed: {
					[CONFIG_PATH]: "",
					"/repo/schemas/basic-0.9.json": emitted(Config, "https://old.example.com/basic-0.9.json"),
				},
			});
			assert.strictEqual(code, 1);
			assert.include(report(err), "FrozenVersionIdMismatchError");
			assert.include(report(err), "https://old.example.com/basic-0.9.json");
			assert.isFalse(volume.has(BASIC_PATH), "nothing is written before the frozen check clears");
		}),
	);

	for (const command of ["build", "check"]) {
		it.effect(`a url another config's slice advertises fails ${command} at exit 1, naming both slices`, () =>
			Effect.gen(function* () {
				const other = "/repo/schemas/catalogs/other.json";
				const { code, out, err } = yield* runCli(schema(command), {
					deps,
					seed: { ...builtSeed, [other]: builtSeed[SLICE_PATH] as string },
				});
				assert.strictEqual(code, 1);
				assert.include(report(err), "CatalogMergeError");
				assert.include(report(err), `url ${BASIC_ID} is advertised by ${other}, ${SLICE_PATH}`);
				assert.isTrue(has(out, "✗ merged", "blocked", CATALOG, "not written: fix the slices"), text(out));
				assert.isTrue(
					has(out, "error", `url ${BASIC_ID} advertised by schemas/catalogs/other.json, ${SLICE}`),
					text(out),
				);
			}),
		);

		it.effect(`a catalogDir that is a file is a config error at exit 2 under ${command}`, () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema(command), {
					deps,
					seed: { [CONFIG_PATH]: "", "/repo/schemas/catalogs": "not a directory\n" },
				});
				assert.strictEqual(code, 2);
				assert.include(report(err), "catalogDir /repo/schemas/catalogs cannot be listed (not a directory)");
			}),
		);
	}

	it.effect("a catalog name conflict is reported in JSON on stdout and in the failure on stderr", () =>
		Effect.gen(function* () {
			const other = "/repo/schemas/catalogs/other.json";
			const { code, stdoutCalls, err } = yield* runCli(schema("check", "--format=json"), {
				deps,
				seed: {
					...builtSeed,
					[other]: `${JSON.stringify([{ name: "basic", description: "d", fileMatch: [], url: "https://example.com/other.json" }])}\n`,
				},
			});
			assert.strictEqual(code, 1);
			assert.include(report(err), `name basic is advertised by ${other}, ${SLICE_PATH}`);
			assert.include(report(err), "Give each catalog URL and name to exactly one config");
			assert.lengthOf(stdoutCalls, 1);
			const parsed = JSON.parse(stdoutCalls[0] as string) as { catalog: { merged: Record<string, unknown> } };
			assert.strictEqual(parsed.catalog.merged.outcome, "blocked");
		}),
	);

	it.effect("CatalogMergeError names why each invalid slice is invalid", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("check"), {
				deps,
				seed: {
					...builtSeed,
					"/repo/schemas/catalogs/extra.json": `${JSON.stringify([{ name: "e", description: "d", fileMatch: [], url: "https://example.com/e.json", extra: 1 }])}\n`,
					"/repo/schemas/catalogs/text.json": "not json\n",
				},
			});
			assert.strictEqual(code, 1);
			assert.include(
				report(err),
				'/repo/schemas/catalogs/extra.json is invalid: Expected no excess property at [0]["extra"]',
			);
			assert.include(report(err), "/repo/schemas/catalogs/text.json is invalid: not JSON");
		}),
	);

	it.effect("an orphaned slice is stale under check, and reported but kept under build", () =>
		Effect.gen(function* () {
			const uncataloged = depsFor(
				SchemastoreConfig.defineConfig({
					name: "test",
					outputDir: "/repo/schemas",
					baseUrl: "https://example.com/schemas",
					schemas: { basic: { schema: Config, layout: "flat", versions: ["1.0"] } },
				}),
			);
			const checked = yield* runCli(schema("check"), { deps: uncataloged, seed: builtSeed });
			assert.strictEqual(checked.code, 1);
			assert.include(report(checked.err), "1 orphaned output(s) must be deleted by hand; build never will.");
			assert.notInclude(report(checked.err), "effected schema build", "a build cannot clear it");
			const built = yield* runCli(schema("build"), { deps: uncataloged, seed: builtSeed });
			assert.strictEqual(built.code, 0);
			assert.isTrue(built.volume.has(SLICE_PATH), "build reports the orphaned slice but never deletes it");

			// With the slice deleted by hand, the merged catalog is the orphan.
			const { [SLICE_PATH]: _slice, ...withoutSlice } = builtSeed;
			const next = yield* runCli(schema("check"), { deps: uncataloged, seed: withoutSlice });
			assert.strictEqual(next.code, 1);
			assert.isTrue(
				has(next.out, "✗ merged", "orphaned", CATALOG, "no catalog slice remains: delete it by hand, build never will"),
				text(next.out),
			);
			assert.include(next.out, "delete each orphaned output by hand");
			assert.notInclude(next.out, "run: effected schema build", "a build cannot clear it");
			assert.include(report(next.err), "1 orphaned output(s) must be deleted by hand; build never will.");
			assert.notInclude(report(next.err), "stale", "a build cannot clear it, so the message prescribes none");
			const rebuilt = yield* runCli(schema("build"), { deps: uncataloged, seed: withoutSlice });
			assert.strictEqual(rebuilt.code, 0);
			assert.isTrue(rebuilt.volume.has(CATALOG_PATH), "build reports the orphaned merged catalog but never deletes it");
		}),
	);

	it.effect("an orphaned document at a sibling shape is stale under check, and reported but kept under build", () =>
		Effect.gen(function* () {
			const orphan = "/repo/schemas/1.0/basic-1.0.json";
			const seed = { ...builtSeed, [orphan]: emitted(Config, "https://example.com/schemas/1.0/basic-1.0.json") };
			const checked = yield* runCli(schema("check"), { deps, seed });
			assert.strictEqual(checked.code, 1);
			assert.isTrue(
				has(
					checked.out,
					"✗ orphaned",
					"schemas/1.0/basic-1.0.json",
					"nothing claims it: delete it by hand, build never will",
				),
				text(checked.out),
			);
			const built = yield* runCli(schema("build"), { deps, seed });
			assert.strictEqual(built.code, 0);
			assert.isTrue(built.volume.has(orphan), "build reports the orphan but never deletes it");
		}),
	);

	const denied = (method: "readFileString" | "open", path: string) =>
		PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method,
			pathOrDescriptor: path,
		});

	it.effect("a schema that cannot be converted exits 2 as SchemaConfigError, naming it and the cause", () =>
		Effect.gen(function* () {
			let deep: Schema.Constraint = Schema.String;
			for (let index = 0; index < 200; index++) deep = Schema.Struct({ inner: deep });
			const config = SchemastoreConfig.defineConfig({
				name: "test",
				outputDir: "/repo/schemas",
				baseUrl: "https://example.com/schemas",
				schemas: { deep: { schema: deep, layout: "flat" } },
			});
			const { code, err } = yield* runCli(schema("check"), { deps: depsFor(config), seed: { [CONFIG_PATH]: "" } });
			assert.strictEqual(code, 2, report(err));
			const failure = err.find((line) => line.startsWith("✗ SchemaConfigError: ")) ?? "";
			assert.include(failure, "deep.json");
			assert.include(failure, "nests deeper than 256 levels");
		}),
	);

	it.effect("a document that cannot be read exits 3 as SchemaRunError, naming its path", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("check"), {
				deps,
				seed: builtSeed,
				faults: {
					readFileString: (path) => (path === BASIC_PATH ? Effect.fail(denied("readFileString", path)) : undefined),
				},
			});
			assert.strictEqual(code, 3, report(err));
			assert.include(report(err), "✗ SchemaRunError: ");
			assert.include(report(err).replace(/\n\s*/g, ""), BASIC_PATH);
		}),
	);

	it.effect("a document that cannot be written exits 3 as SchemaRunError, naming its path", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("build"), {
				deps,
				seed: { [CONFIG_PATH]: "" },
				faults: {
					makeDirectory: (path) => (path.startsWith("/repo/schemas") ? Effect.fail(denied("open", path)) : undefined),
				},
			});
			assert.strictEqual(code, 3, report(err));
			assert.include(report(err), "✗ SchemaRunError: ");
			assert.include(report(err).replace(/\n\s*/g, ""), BASIC_PATH);
		}),
	);

	it.effect("a validator that cannot run exits 3 as SchemaRunError, with the cause", () =>
		Effect.gen(function* () {
			const { code, err } = yield* runCli(schema("build"), {
				deps: depsFor(basicConfig(), {
					validator: SchemaValidator.layerTest({
						validate: () =>
							Effect.fail(new SchemaValidator.SchemaValidatorError({ cause: new Error("engine exploded") })),
					}),
				}),
				seed: { [CONFIG_PATH]: "" },
			});
			assert.strictEqual(code, 3);
			assert.isTrue(
				err.some((line) => line.startsWith("✗ SchemaRunError: ") && line.includes("engine exploded")),
				report(err),
			);
		}),
	);

	describe("usage", () => {
		it.effect("--bogus is a usage error at exit 64", () =>
			Effect.gen(function* () {
				const { code, out } = yield* runCli(schema("build", "--bogus"), { deps, seed: { [CONFIG_PATH]: "" } });
				assert.strictEqual(code, 64);
				assert.deepStrictEqual(out, []);
			}),
		);

		it.effect("--drift=loose is a usage error at exit 64", () =>
			Effect.gen(function* () {
				const { code } = yield* runCli(schema("build", "--drift=loose"), { deps, seed: { [CONFIG_PATH]: "" } });
				assert.strictEqual(code, 64);
			}),
		);

		it.effect("schema with no subcommand shows help at exit 0, naming all three", () =>
			Effect.gen(function* () {
				const { code, out } = yield* runCli(schema(), { deps });
				assert.strictEqual(code, 0);
				for (const command of ["build", "check", "validate"]) assert.include(out.join("\n"), command);
			}),
		);

		it.effect("help beside a parse error still exits 0: build --bogus --help", () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema("build", "--bogus", "--help"), { deps });
				assert.strictEqual(code, 0);
				assert.isFalse(err.some((line) => line.startsWith("✗ ")));
			}),
		);

		it.effect("--wizard on a run nobody can answer is a usage error at exit 64", () =>
			Effect.gen(function* () {
				const { code } = yield* runCli(schema("build", "--wizard"), { deps, seed: { [CONFIG_PATH]: "" } });
				assert.strictEqual(code, 64);
			}),
		);

		it.effect("subcommand help summarizes inherited flags", () =>
			Effect.gen(function* () {
				const { code, out } = yield* runCli(schema("build", "--help"), { deps });
				assert.strictEqual(code, 0);
				const help = out.join("\n");
				assert.include(help, "--force", "its own flags are listed");
				assert.include(help, "--ignore-version-mismatch");
				assert.notInclude(help, "--audience", "the shared flags are one line, not a list");
				assert.include(help.toLowerCase(), "inherited");
			}),
		);

		it.effect("effected --version is unchanged", () =>
			Effect.gen(function* () {
				const { code, out } = yield* runCli(["--version"], { deps });
				assert.strictEqual(code, 0);
				assert.deepStrictEqual(out, [`effected ${CLI_VERSION}`]);
			}),
		);
	});

	describe("validate", () => {
		const PAYLOAD_PATH = "/repo/payload.json";

		const payloadSeed = (payload: unknown): MemoryFileSystem.Seed => ({
			...builtSeed,
			[PAYLOAD_PATH]: `${JSON.stringify(payload)}\n`,
		});

		it.effect("a conforming payload validates against its $schema identity at exit 0", () =>
			Effect.gen(function* () {
				const { code, out } = yield* runCli(schema("validate", "payload.json"), {
					deps,
					seed: payloadSeed({ $schema: BASIC_ID, name: "x" }),
				});
				assert.strictEqual(code, 0);
				assert.include(out, `✓ valid: conforms to ${BASIC}`);
			}),
		);

		it.effect("a document declaring $schema validates the payload verbatim, self-reference included", () =>
			Effect.gen(function* () {
				const SelfReferencing = Schema.Struct({ $schema: Schema.Literal(BASIC_ID), name: Schema.String });
				const { code, out } = yield* runCli(schema("validate", "payload.json"), {
					deps,
					seed: {
						...builtSeed,
						[BASIC_PATH]: emitted(SelfReferencing, BASIC_ID),
						[PAYLOAD_PATH]: `${JSON.stringify({ $schema: BASIC_ID, name: "x" })}\n`,
					},
				});
				assert.strictEqual(code, 0);
				assert.include(out, `✓ valid: conforms to ${BASIC}`);
			}),
		);

		it.effect("a rootAnnotations-wrapped shared $ref root declaring $schema validates verbatim", () =>
			Effect.gen(function* () {
				class Shared extends Schema.Class<Shared>("Shared")({
					$schema: Schema.Literal(BASIC_ID),
					name: Schema.String,
					children: Schema.Array(Schema.suspend((): Schema.Codec<Shared> => Shared)),
				}) {}
				const wrapped = Result.getOrThrow(
					Result.getOrThrow(
						StoreDocument.fromSchemaResult(Shared, { $id: BASIC_ID, rootAnnotations: { title: "T" } }),
					).serializeResult(),
				);
				const { code } = yield* runCli(schema("validate", "payload.json"), {
					deps,
					seed: {
						...builtSeed,
						[BASIC_PATH]: wrapped,
						[PAYLOAD_PATH]: `${JSON.stringify({ $schema: BASIC_ID, name: "x", children: [] })}\n`,
					},
				});
				assert.strictEqual(code, 0);
			}),
		);

		it.effect("validate prints file:line:col for each finding", () =>
			Effect.gen(function* () {
				const { code, out, err } = yield* runCli(schema("validate", "payload.json"), {
					deps,
					seed: {
						...builtSeed,
						[PAYLOAD_PATH]: `{\n  "$schema": "${BASIC_ID}",\n  "name": 42\n}\n`,
					},
				});
				assert.strictEqual(code, 1);
				assert.include(report(err), "ValidationFailedError");
				const finding = out.find((line) => line.includes("/name"));
				assert.isDefined(finding, out.join("\n"));
				assert.include(finding, "payload.json:3:11");
				assert.include(finding, "type");
				assert.include(out, `✗ invalid: 1 finding, does not conform to ${BASIC_ID}`);
			}),
		);

		it.effect("--quiet prints the verdict alone for a valid payload, and --quiet --verbose exits 64", () =>
			Effect.gen(function* () {
				const seed = payloadSeed({ $schema: BASIC_ID, name: "x" });
				const quiet = yield* runCli(schema("validate", "payload.json", "--quiet"), { deps, seed });
				assert.deepStrictEqual(quiet.out, [`✓ valid: conforms to ${BASIC}`]);
				const verbose = yield* runCli(schema("validate", "payload.json", "--verbose"), { deps, seed });
				assert.strictEqual(verbose.code, 0);
				assert.include(verbose.out, `✓ valid: conforms to ${BASIC}`);
				const both = yield* runCli(schema("validate", "payload.json", "--quiet", "--verbose"), { deps, seed });
				assert.strictEqual(both.code, 64);
				assert.deepStrictEqual(both.out, []);
			}),
		);

		it.effect("a frozen version's $id resolves to its committed document", () =>
			Effect.gen(function* () {
				const { code, out } = yield* runCli(schema("validate", "payload.json"), {
					deps: depsFor(basicConfig({ versions: ["1.0", "2.0"] })),
					seed: {
						[CONFIG_PATH]: "",
						[BASIC_PATH]: emitted(Config, BASIC_ID),
						[PAYLOAD_PATH]: `${JSON.stringify({ $schema: BASIC_ID, name: "x" })}\n`,
					},
				});
				assert.strictEqual(code, 0);
				assert.include(out, `✓ valid: conforms to ${BASIC}`);
			}),
		);

		it.effect("--schema names a file directly and needs no config", () =>
			Effect.gen(function* () {
				const { code, out } = yield* runCli(schema("validate", "payload.json", "--schema", "local/basic.schema.json"), {
					// No importModule: reaching for a config would fail discovery.
					deps: { cwd: "/repo" },
					seed: {
						"/repo/local/basic.schema.json": `${JSON.stringify({
							type: "object",
							properties: { name: { type: "string" } },
							required: ["name"],
						})}\n`,
						[PAYLOAD_PATH]: `${JSON.stringify({ name: "x" })}\n`,
					},
				});
				assert.strictEqual(code, 0);
				assert.include(out, "✓ valid: conforms to local/basic.schema.json");
			}),
		);

		it.effect("a --schema document that is a JSON array, not an object, exits 2", () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema("validate", "payload.json", "--schema", "local/array.schema.json"), {
					deps: { cwd: "/repo" },
					seed: {
						"/repo/local/array.schema.json": `${JSON.stringify([{ type: "object" }])}\n`,
						[PAYLOAD_PATH]: `${JSON.stringify({ name: "x" })}\n`,
					},
				});
				assert.strictEqual(code, 2);
				assert.include(report(err), "is not a JSON object");
			}),
		);

		it.effect("an unresolvable $schema exits 2", () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema("validate", "payload.json"), {
					deps,
					seed: payloadSeed({ $schema: "https://example.com/schemas/nope.json", name: "x" }),
				});
				assert.strictEqual(code, 2);
				assert.include(report(err), "no schema in the config derives this $id or url");
			}),
		);

		it.effect("a payload naming nothing is a usage error at exit 64", () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema("validate", "payload.json"), {
					deps,
					seed: payloadSeed({ name: "x" }),
				});
				assert.strictEqual(code, 64);
				assert.include(report(err), "--schema");
			}),
		);

		it.effect("a malformed payload exits 2", () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema("validate", "payload.json"), {
					deps,
					seed: { ...builtSeed, [PAYLOAD_PATH]: "not json\n" },
				});
				assert.strictEqual(code, 2);
				assert.include(report(err), "PayloadError");
			}),
		);

		it.effect("a missing payload exits 2", () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema("validate", "payload.json"), { deps, seed: builtSeed });
				assert.strictEqual(code, 2);
				assert.include(report(err), "PayloadError");
			}),
		);

		it.effect(
			"a version mismatch on an identity reference exits 2, and --ignore-version-mismatch warns and proceeds",
			() =>
				Effect.gen(function* () {
					const seed = {
						[CONFIG_PATH]: "",
						[PAYLOAD_PATH]: `${JSON.stringify({ $schema: "https://nope", name: "x" })}\n`,
					};
					const refused = yield* runCli(schema("validate", "payload.json"), { deps: depsFor(foreignConfig), seed });
					assert.strictEqual(refused.code, 2);
					assert.include(report(refused.err), "0.0.1");
					const ignored = yield* runCli(schema("validate", "payload.json", "--ignore-version-mismatch"), {
						deps: depsFor(foreignConfig),
						seed,
					});
					// It went on past the mismatch, warned, and then the reference failed to resolve.
					assert.strictEqual(ignored.code, 2);
					assert.isTrue(
						ignored.err.some((line) => line.includes("0.0.1")),
						report(ignored.err),
					);
					assert.include(report(ignored.err), "SchemaResolutionError");
				}),
		);

		it.effect("a document of an unsupported draft exits 2 and names the draft", () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema("validate", "payload.json", "--schema", "old.json"), {
					deps,
					seed: {
						[PAYLOAD_PATH]: "{}",
						"/repo/old.json": JSON.stringify({ $schema: "http://json-schema.org/draft-04/schema#" }),
					},
				});
				assert.strictEqual(code, 2);
				assert.include(report(err), "draft-04");
			}),
		);

		it.effect("--format json writes the report to stdout and the human lines to stderr", () =>
			Effect.gen(function* () {
				const { code, stdoutCalls, err } = yield* runCli(schema("validate", "payload.json", "--format", "json"), {
					deps,
					seed: payloadSeed({ $schema: BASIC_ID, name: 42 }),
				});
				assert.strictEqual(code, 1);
				assert.lengthOf(stdoutCalls, 1, "exactly one JSON document on stdout");
				const parsed = JSON.parse(stdoutCalls[0] ?? "") as {
					payload: string;
					schema: string;
					document: string;
					valid: boolean;
					findings: ReadonlyArray<{ path: string; keyword?: string; location?: { line: number } }>;
				};
				assert.isFalse(parsed.valid);
				assert.strictEqual(parsed.payload, PAYLOAD_PATH);
				assert.strictEqual(parsed.schema, BASIC_ID);
				assert.strictEqual(parsed.document, BASIC_PATH);
				assert.lengthOf(parsed.findings, 1);
				assert.strictEqual(parsed.findings[0]?.path, "/name");
				assert.strictEqual(parsed.findings[0]?.keyword, "type");
				assert.strictEqual(parsed.findings[0]?.location?.line, 1);
				assert.isTrue(
					err.some((line) => line.includes("/name")),
					`the human finding lines move to stderr:\n${report(err)}`,
				);
			}),
		);

		it.effect("an engine that cannot run against the payload exits 3 as SchemaRunError, with the cause", () =>
			Effect.gen(function* () {
				const { code, err } = yield* runCli(schema("validate", "payload.json"), {
					deps: depsFor(basicConfig(), {
						instanceValidator: InstanceValidator.layerTest({
							validate: () =>
								Effect.fail(new InstanceValidator.InstanceValidatorError({ cause: new Error("engine exploded") })),
						}),
					}),
					seed: payloadSeed({ $schema: BASIC_ID, name: "x" }),
				});
				assert.strictEqual(code, 3);
				assert.isTrue(
					err.some((line) => line.startsWith("✗ SchemaRunError: ") && line.includes("engine exploded")),
					report(err),
				);
			}),
		);

		it.effect("the instanceValidator seam replaces the engine", () =>
			Effect.gen(function* () {
				const { code, out } = yield* runCli(schema("validate", "payload.json"), {
					deps: depsFor(basicConfig(), {
						instanceValidator: InstanceValidator.layerTest({
							validate: () =>
								Effect.succeed([
									InstanceValidator.InstanceFinding.make({ path: "/stubbed", message: "from the double" }),
								]),
						}),
					}),
					seed: payloadSeed({ $schema: BASIC_ID, name: "x" }),
				});
				assert.strictEqual(code, 1);
				assert.isTrue(
					out.some((line) => line.includes("/stubbed") && line.includes("from the double")),
					out.join("\n"),
				);
			}),
		);
	});
});
