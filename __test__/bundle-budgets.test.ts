import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { transform } from "esbuild";
import { afterAll, assert, beforeAll, describe, it } from "vitest";
import type { Budget, Measurement } from "../lib/scripts/bundle-budgets.js";
import {
	BUNDLERS,
	CONSUMER_PREFIX,
	absentFoundIn,
	budgetFailures,
	bundle,
	describeWrite,
	formatBudgets,
	measure,
	parseBudgets,
	readBudgets,
	rewriteBudgets,
} from "../lib/scripts/bundle-budgets.js";
import { budgetPackages, buildFilters, kitClosure, packageDir } from "../lib/scripts/test-builds.js";

/**
 * A consumer that imports one member of a kit package stays at or under its size budget.
 *
 * @remarks
 * The budgets are `lib/configs/bundle-budgets.json` and `lib/scripts/bundle-budgets.ts` measures them, on built
 * packages, so this file runs in the `e2e` tier. A budget changes legitimately when a package's own code or a kit
 * dependency of it grows or shrinks for a reason the commit states; lower it when a package converts.
 * Budgets are per bundler, because the two drop unused code by different rules; neither number is always the larger.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const budgets = readBudgets();

const run = (budget: Budget, root?: string): Promise<Measurement> => Effect.runPromise(measure(budget, root));

/** The path and the text of each `.js` file in the built package `name`. */
const builtSources = (name: string): ReadonlyArray<{ readonly path: string; readonly text: string }> => {
	const built = join(packageDir(name, ROOT), "dist", "prod", "npm", "pkg");
	return readdirSync(built, { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".js"))
		.map((file) => join(built, file))
		.map((path) => ({ path, text: readFileSync(path, "utf8") }));
};

const printed = new Map<string, Promise<ReadonlyArray<string>>>();

/**
 * The same files as esbuild prints them without their comments, which no minified bundle holds. Dropping the whitespace
 * is what drops a comment inside an expression, and the charset keeps a string's characters unescaped. `sourcefile` makes
 * a parse failure name the built file instead of `<stdin>`.
 */
const builtCode = (name: string): Promise<ReadonlyArray<string>> => {
	const known = printed.get(name);
	if (known !== undefined) return known;
	const code = Promise.all(
		builtSources(name).map(
			async ({ path, text }) =>
				(await transform(text, { sourcefile: path, minifyWhitespace: true, legalComments: "none", charset: "utf8" }))
					.code,
		),
	);
	printed.set(name, code);
	return code;
};

/** Each `absent` string of `budget` that the code of its built package does not hold, so no bundle could ever hold it. */
const absentNowhere = async (budget: Budget): Promise<ReadonlyArray<string>> => {
	const markers = new Set(BUNDLERS.flatMap((bundler) => budget.absent?.[bundler] ?? []));
	if (markers.size === 0) return [];
	const code = await builtCode(budget.package);
	return [...markers].filter((marker) => !code.some((text) => text.includes(marker)));
};

const semver = budgets.find((budget) => budget.package === "@effected/semver") as Budget;

describe("the budgets", () => {
	it("cover the seventy-nine one-member consumers, each with a number per bundler", () => {
		assert.deepStrictEqual(
			budgets.map((budget) => `${budget.package}${budget.entry.slice(1)} ${budget.member}`),
			[
				"@effected/files AtomicFile.write",
				"@effected/files/AtomicFile write",
				"@effected/semver SemVer.parse",
				"@effected/semver/SemVer parse",
				"@effected/jsonc Jsonc.parse",
				"@effected/jsonc/Jsonc parse",
				"@effected/toml Toml.parse",
				"@effected/toml/Toml parse",
				"@effected/yaml Yaml.parse",
				"@effected/yaml/Yaml parse",
				"@effected/markdown Markdown.parse",
				"@effected/markdown/Markdown parse",
				"@effected/markdown/MarkdownStringify stringify",
				"@effected/markdown LintRules.MD001",
				"@effected/markdown/LintRules MD001",
				"@effected/glob GlobPattern.compile",
				"@effected/glob/GlobPattern compile",
				"@effected/manifest BundleManifest.decode",
				"@effected/manifest/BundleManifest decode",
				"@effected/facts FactGraph.FactCycleError",
				"@effected/facts/FactGraph FactCycleError",
				"@effected/telemetry SpanSeal.seal",
				"@effected/telemetry SpawnMetrics.observeSpawn",
				"@effected/telemetry/SpawnMetrics observeSpawn",
				"@effected/source LineDiff.unified",
				"@effected/source/LineDiff unified",
				"@effected/source SourceEdit.applyAll",
				"@effected/source/SourceEdit applyAll",
				"@effected/memfs MemoryFileSystem.layer",
				"@effected/memfs/MemoryFileSystem layer",
				"@effected/http ResponseBody.readLimited",
				"@effected/http/ResponseBody readLimited",
				"@effected/crypto HttpRedaction.url",
				"@effected/crypto/HttpRedaction url",
				"@effected/github-commands WorkflowCommand.addMask",
				"@effected/spdx SpdxExpression.parse",
				"@effected/spdx/SpdxExpression parse",
				"@effected/webhooks SharedSecret.verify",
				"@effected/webhooks/SharedSecret verify",
				"@effected/s3 S3Client.S3NotFoundError",
				"@effected/s3/S3Client S3NotFoundError",
				"@effected/templates SectionDocument.parse",
				"@effected/templates/SectionDocument parse",
				"@effected/jsonl Line.parseResult",
				"@effected/jsonl/Line parseResult",
				"@effected/store Utf8Bytes.FromString",
				"@effected/store Store.layer",
				"@effected/store/SqlCache through",
				"@effected/images ImageFacts.decode",
				"@effected/images/ImageFacts decode",
				"@effected/jwt Jwt.verify",
				"@effected/jwt/Jwt verify",
				"@effected/jwt/IdentityToken IdentityToken",
				"@effected/shell ShellCommand.fromSegment",
				"@effected/shell/ShellCommand fromSegment",
				"@effected/shell ShellWord.literalWith",
				"@effected/shell/ShellWord literalWith",
				"@effected/schema-org JsonLdDocument.buildResult",
				"@effected/schema-org/JsonLdDocument buildResult",
				"@effected/lsp LspFrame.encode",
				"@effected/lsp/LspFrame encode",
				"@effected/runtimes RuntimeDistribution.nodeResult",
				"@effected/runtimes/RuntimeDistribution nodeResult",
				"@effected/runtimes RuntimeChecksum.sha256",
				"@effected/runtimes/RuntimeChecksum sha256",
				"@effected/env Sgr.paint",
				"@effected/env/Sgr paint",
				"@effected/walker PosixPath.relative",
				"@effected/walker/PosixPath relative",
				"@effected/commands Run.text",
				"@effected/commands/Run text",
				"@effected/commands/OutputVeil veil",
				"@effected/schemastore CanonicalJson.serializeResult",
				"@effected/schemastore/CanonicalJson serializeResult",
				"@effected/github GitHubClient.layerFromToken",
				"@effected/github/GitHubClient layerFromToken",
				"@effected/github/RetryPolicy none",
				"@effected/oauth OAuthMetadata.discover",
				"@effected/oauth/OAuthMetadata discover",
			],
		);
		for (const budget of budgets) {
			for (const bundler of BUNDLERS) assert.isAbove(budget[bundler], 0, `${budget.member} ${bundler}`);
		}
	});

	it("refuse an entry with a bundler's number missing, or with a key no budget has", () => {
		const { rolldown, ...without } = semver;
		assert.throws(() => parseBudgets([without]), /rolldown/);
		const { esbuild: _, ...withoutEsbuild } = semver;
		assert.throws(() => parseBudgets([withoutEsbuild]), /esbuild/);
		assert.throws(() => parseBudgets([{ ...semver, rollup: rolldown }]), /rollup/);
		assert.deepStrictEqual(parseBudgets([{ ...semver, importFree: true }]), [{ ...semver, importFree: true }]);
		// An entry that expects imports leaves the key out, so `false` is a mistake.
		assert.throws(() => parseBudgets([{ ...semver, importFree: false }]), /importFree/);
	});

	for (const budget of budgets) {
		it(`hold ${budget.package}${budget.entry.slice(1)} ${budget.member}`, async () => {
			assert.deepStrictEqual(budgetFailures(budget, await run(budget)), []);
		});
	}
});

describe("a budget the gate must judge", () => {
	let measured: Measurement;
	beforeAll(async () => {
		measured = await run(semver);
	});

	it("fails when the marker is absent from the output, naming the member", async () => {
		const absent = { ...semver, marker: "effected.semver.NoSuchMember" };
		const [failure, ...rest] = budgetFailures(absent, await run(absent));
		assert.deepStrictEqual(rest, []);
		assert.include(failure, "@effected/semver SemVer.parse");
		assert.include(failure, "effected.semver.NoSuchMember");
		assert.include(failure, "under rolldown and esbuild");
	});

	for (const bundler of BUNDLERS) {
		it(`fails at 1 byte under ${bundler}, naming the measured size`, () => {
			const [failure, ...rest] = budgetFailures({ ...semver, [bundler]: 1 }, measured);
			assert.deepStrictEqual(rest, []);
			assert.include(failure, `${measured[bundler]} bytes under ${bundler}`);
		});

		it(`passes at exactly the size measured under ${bundler}, and fails one byte under it`, () => {
			const size = measured[bundler];
			assert.deepStrictEqual(budgetFailures({ ...semver, [bundler]: size }, measured), []);
			assert.lengthOf(budgetFailures({ ...semver, [bundler]: size - 1 }, measured), 1);
		});
	}

	it("an absent marker found in the bundle fails", async () => {
		const markers = ["effected.semver.SemVer.parse"];
		const listed = { ...semver, absent: { rolldown: markers, esbuild: markers } };
		assert.deepStrictEqual(
			budgetFailures(listed, await run(listed)),
			BUNDLERS.map(
				(bundler) =>
					`@effected/semver SemVer.parse  ${bundler}  contains "effected.semver.SemVer.parse", which the member does not use`,
			),
		);
	});

	it("an absent marker that is missing passes", async () => {
		const markers = ["effected.semver.NoSuchMember"];
		const listed = { ...semver, absent: { rolldown: markers, esbuild: markers } };
		assert.deepStrictEqual(budgetFailures(listed, await run(listed)), []);
	});

	it("an absent marker listed for one bundler passes when only the other bundle holds it", () => {
		const marker = "effected.semver.Range.parse";
		const listed = { ...semver, absent: { rolldown: [marker] } };
		const consumer = {
			rolldown: `"effected.semver.SemVer.parse"`,
			esbuild: `"effected.semver.SemVer.parse""${marker}"`,
		};
		assert.deepStrictEqual(absentFoundIn(listed, consumer), []);
		assert.deepStrictEqual(absentFoundIn({ ...semver, absent: { esbuild: [marker] } }, consumer), [
			{ bundler: "esbuild", marker },
		]);
	});

	it("lists no absent marker the built package does not hold, which no bundle could fail on", async () => {
		assert.isTrue(
			budgets.some((budget) => budget.absent !== undefined),
			"no budget lists an absent marker",
		);
		const nowhere = await Promise.all(
			budgets.map(async (budget) => (await absentNowhere(budget)).map((marker) => `${budget.package} ${marker}`)),
		);
		assert.deepStrictEqual(nowhere.flat(), [], "a renamed span or message leaves its old text here; write the new one");
	});

	it("names an absent marker the built package does not hold (positive control)", async () => {
		const renamed = "effected.semver.SemVer.renamedAway";
		const listed = { ...semver, absent: { rolldown: ["effected.semver.SemVer.parse", renamed], esbuild: [renamed] } };
		assert.deepStrictEqual(await absentNowhere(listed), [renamed]);
	});

	it("names an absent marker the built package holds in a comment alone, which no bundle keeps (positive control)", async () => {
		// Each comment is inside an expression, on a field of an object passed to a call: esbuild prints that kind again
		// unless it drops the whitespace, and drops a comment between statements either way.
		const commented = ["The version the operator is applied against.", "The version that was not found."];
		const sources = builtSources(semver.package);
		for (const comment of commented) {
			assert.isTrue(
				sources.some(({ text }) => text.includes(comment)),
				`the build keeps "${comment}", which this control reads; name another comment it keeps`,
			);
		}
		const listed = { ...semver, absent: { rolldown: ["effected.semver.SemVer.parse", ...commented] } };
		assert.deepStrictEqual(await absentNowhere(listed), commented);
	});

	it("refuse an absent key that names no bundler", () => {
		assert.throws(() => parseBudgets([{ ...semver, absent: { rollup: ["x"] } }]), /rollup/);
	});

	describe("a consumer of another member", () => {
		const others: Readonly<Record<string, string>> = {
			"@effected/files": "OpenFile",
			"@effected/files/AtomicFile": "readFileStringOption",
			"@effected/semver": "VersionCache.EmptyCacheError",
			"@effected/semver/SemVer": "InvalidVersionError",
			"@effected/jsonc": "JsoncEdit.Range",
			"@effected/jsonc/Jsonc": "ParseErrorCode",
			"@effected/toml": "TomlEdit.applyAll",
			"@effected/toml/Toml": "StringifyOptions",
			"@effected/yaml": "YamlEdit.applyAll",
			"@effected/yaml/Yaml": "StringifyOptions",
			"@effected/markdown": "MarkdownEdit.applyAll",
			"@effected/markdown/Markdown": "ParseOptions",
			"@effected/markdown/MarkdownStringify": "MarkdownStringifyError",
			"@effected/markdown/LintRules": "MD013",
			"@effected/glob": "Wildcard.Options",
			"@effected/glob/GlobPattern": "GlobPatternError",
			"@effected/manifest": "BundleManifest.isKnownRegistryType",
			"@effected/manifest/BundleManifest": "SbomRef",
			"@effected/facts": "FactGraph.label",
			"@effected/facts/FactGraph": "label",
			"@effected/telemetry": "CauseMessage.fromUnknown",
			"@effected/telemetry/SpawnMetrics": "observeExit",
			"@effected/source": "EditDistance.suggest",
			"@effected/source/LineDiff": "compute",
			"@effected/source/SourceEdit": "isInside",
			"@effected/memfs": "MemoryFileSystem.file",
			"@effected/memfs/MemoryFileSystem": "file",
			"@effected/http": "HttpTracing.withoutPropagation",
			"@effected/http/ResponseBody": "HttpBodyTooLargeError",
			"@effected/crypto": "ConstantTime.equal",
			"@effected/crypto/HttpRedaction": "isSensitiveHeader",
			"@effected/github-commands": "CommandNeutralizer.text",
			"@effected/spdx": "License.InvalidSpdxExpressionError",
			"@effected/spdx/SpdxExpression": "LicenseNode",
			"@effected/webhooks": "GitHub.verify",
			"@effected/webhooks/SharedSecret": "attest",
			"@effected/s3": "S3ListPage.S3ListPage",
			"@effected/s3/S3Client": "S3TransportError",
			"@effected/templates": "CommentStyle.hash",
			"@effected/templates/SectionDocument": "SectionParseError",
			"@effected/jsonl": "LineSlice.LineSlice",
			"@effected/jsonl/Line": "byteLength",
			"@effected/store": "SqlCache.degrading",
			"@effected/store/SqlCache": "CacheError",
			"@effected/images": "ImageFormat.ImageFormat",
			"@effected/images/ImageFacts": "ImageParseError",
			"@effected/jwt": "JwtKey.fromJwk",
			"@effected/jwt/Jwt": "sign",
			"@effected/jwt/IdentityToken": "IdentityTokenError",
			"@effected/shell": "ShellGroup.ShellGroup",
			"@effected/shell/ShellCommand": "splitString",
			"@effected/shell/ShellWord": "ShellWord",
			"@effected/schema-org": "Person.Person",
			"@effected/schema-org/JsonLdDocument": "Node",
			"@effected/lsp": "LspUri.toPath",
			"@effected/lsp/LspFrame": "ErrorCode",
			"@effected/runtimes": "JsRuntime.JsRuntime",
			"@effected/runtimes/RuntimeDistribution": "Os",
			"@effected/runtimes/RuntimeChecksum": "ChecksumFetchError",
			"@effected/env": "Audience.detect",
			"@effected/env/Sgr": "strip",
			"@effected/walker": "Confine.relativeResult",
			"@effected/walker/PosixPath": "basename",
			"@effected/commands": "Redaction.apply",
			"@effected/commands/Run": "KILL_GRACE",
			"@effected/commands/OutputVeil": "unveil",
			"@effected/schemastore": "SchemastoreVersion.get",
			"@effected/schemastore/CanonicalJson": "JsonDepthExceededError",
			"@effected/github": "GitHubError",
			"@effected/github/GitHubClient": "RateLimitSnapshot",
			"@effected/github/RetryPolicy": "standard",
			"@effected/oauth": "TokenSet.isExpired",
			"@effected/oauth/OAuthMetadata": "OAuthMetadataError",
		};
		// esbuild keeps every member of a namespace reached through the root index, and none of these packages has a
		// namespace that does not hold the marker's code, so only rolldown can tell its root members apart.
		const rolldownOnly = new Set(["@effected/manifest", "@effected/facts", "@effected/memfs"]);
		for (const budget of budgets) {
			const specifier = budget.package + budget.entry.slice(1);
			const member = others[specifier] as string;
			const bundlers = rolldownOnly.has(specifier) ? (["rolldown"] as const) : BUNDLERS;
			it(`of ${specifier}, ${member}, does not hold the marker of ${budget.member}, so the marker proves the member`, async () => {
				for (const bundler of bundlers) {
					const code = await Effect.runPromise(bundle({ ...budget, member }, bundler));
					assert.isAbove(code.length, 0, member);
					assert.notInclude(code, budget.marker, `a consumer of ${member} under ${bundler}`);
				}
			});
		}
	});
});

/** The manifest the package's build publishes. */
const builtManifest = (name: string): Readonly<Record<string, unknown>> =>
	JSON.parse(readFileSync(join(packageDir(name, ROOT), "dist", "prod", "npm", "pkg", "package.json"), "utf8"));

/**
 * Each specifier `code` imports, by `from`, a bare `import` or `import()`. The `from` of an import is no member and is
 * not called, which tells it from the one in `Buffer.from("abc")`. It never follows a quote, a backtick or a hyphen,
 * which tells it from the strings `"from"` and `"close-from"`. An `import` statement or call never follows a quote,
 * a backtick, a name's character or a member access's dot, which tells it from the string `"import"` and from
 * `x.import()` and `x?.import()`. The last dot of a spread is no member access, so `...import()` is read.
 */
const specifiersOf = (code: string): ReadonlyArray<string> =>
	[...code.matchAll(/(?:(?<![\w$."'`-])from|(?<![\w$"'`]|(?<!\.\.)\.)import\s*\(?)\s*["'`]([^"'`]+)["'`]/g)].map(
		([, from]) => from as string,
	);

/** Whether an install of a package with `manifest` brings nothing else with it. */
const declaresNoDependency = (manifest: Readonly<Record<string, unknown>>): boolean =>
	["dependencies", "peerDependencies", "optionalDependencies"].every(
		(field) => Object.keys(manifest[field] ?? {}).length === 0,
	);

/**
 * Fails unless the imports of `code` are those a consumer of a package with `manifest` could have. A budget marked
 * `importFree` expects none, whatever the manifest declares.
 */
const assertImports = (
	code: string,
	manifest: Readonly<Record<string, unknown>>,
	at: string,
	budget: Pick<Budget, "importFree"> = {},
): void => {
	const imports = specifiersOf(code);
	if (budget.importFree || declaresNoDependency(manifest)) {
		assert.deepStrictEqual(imports, [], at);
		return;
	}
	// An empty list here would mean the pattern reads nothing, and the filter below would pass on anything.
	assert.isAbove(imports.length, 0, at);
	assert.deepStrictEqual(
		imports.filter((specifier) => !/^(?:effect(?:\/|$)|node:)/.test(specifier)),
		[],
		at,
	);
};

describe("the control over a bundle's imports", () => {
	const none = { name: "@effected/a" };
	const some = { name: "@effected/a", dependencies: { effect: "1" } };

	it("reads an import written with from, bare or called", () => {
		assert.deepStrictEqual(specifiersOf('import{a}from"effect/A";import"effect/B";await import("effect/C");'), [
			"effect/A",
			"effect/B",
			"effect/C",
		]);
	});

	it("reads no import in a call of a function named from, nor in a name that ends in from", () => {
		for (const code of ['Buffer.from("abc");', 'Array.from("abc");', "a.from`abc`;", '$from"abc"', 'from("abc");']) {
			assert.deepStrictEqual(specifiersOf(code), [], code);
		}
		// positive control: the same reading finds an import beside such a call
		assert.deepStrictEqual(specifiersOf('import{a as from}from"effect/A";Buffer.from("abc");'), ["effect/A"]);
	});

	it("reads no import in a string that is or ends in from", () => {
		for (const code of [
			'new Set(["close-from","group"]);',
			"new Set(['close-from','group']);",
			'kind(["from","effect/A"]);',
			"kind([`from`,`effect/A`]);",
		]) {
			assert.deepStrictEqual(specifiersOf(code), [], code);
		}
		// positive control: the same reading finds each form of import beside such a string
		assert.deepStrictEqual(
			specifiersOf('k=["close-from","x"];import{a}from"effect/A";import*as b from"effect/B";export*from"effect/C";'),
			["effect/A", "effect/B", "effect/C"],
		);
	});

	it("reads no import in a string that says import, nor in a member or a name that ends in import", () => {
		for (const code of [
			'kind(["import","effect/A"]);',
			"kind(['import','effect/A']);",
			"kind([`import`,`effect/A`]);",
			'x.import("effect/A");',
			'$import("effect/A");',
			'reimport("effect/A");',
		]) {
			assert.deepStrictEqual(specifiersOf(code), [], code);
		}
		// positive control: the same reading finds an import beside such a string
		assert.deepStrictEqual(specifiersOf('k="import";import"effect/A";f(`import`,import("effect/B"));'), [
			"effect/A",
			"effect/B",
		]);
	});

	it("reads a dynamic import directly after a spread, and none in a member named import", () => {
		assert.deepStrictEqual(specifiersOf('const a={...await import("effect/A")};const b={...import("effect/B")};'), [
			"effect/A",
			"effect/B",
		]);
		for (const code of ['x.import("effect/C");', 'x?.import("effect/D");', '({...x.import("effect/E")});']) {
			assert.deepStrictEqual(specifiersOf(code), [], code);
		}
	});

	it("accepts a bundle with no import from a package that declares no dependency", () => {
		assert.doesNotThrow(() => assertImports("globalThis.keep=1;", none, "a"));
	});

	it("refuses any import from a package that declares no dependency", () => {
		for (const code of ['import"left-pad";', 'import{a}from"effect/A";', 'import("node:fs");']) {
			assert.throws(() => assertImports(code, none, "a"), /deeply equal/, undefined, code);
		}
	});

	it("refuses a foreign import from a package that has dependencies", () => {
		for (const code of ['import{a}from"effect/A";import"left-pad";', 'import{a}from"effect/A";import("left-pad");']) {
			assert.throws(() => assertImports(code, some, "a"), /deeply equal/, undefined, code);
		}
		assert.doesNotThrow(() => assertImports('import"effect/A";', some, "a"));
	});

	it("refuses an empty list from a package with a dependency of any kind", () => {
		for (const field of ["dependencies", "peerDependencies", "optionalDependencies"]) {
			const manifest = { [field]: { effect: "1" } };
			assert.throws(() => assertImports("globalThis.keep=1;", manifest, "a"), /above \+0/, undefined, field);
		}
	});

	it("accepts an empty list from a package with a dependency when the budget says it is import-free", () => {
		assert.doesNotThrow(() => assertImports("globalThis.keep=1;", some, "a", { importFree: true }));
	});

	it("refuses any import when the budget says the bundle is import-free", () => {
		for (const code of ['import{a}from"effect/A";', 'import"node:fs";', 'import("left-pad");']) {
			assert.throws(() => assertImports(code, some, "a", { importFree: true }), /deeply equal/, undefined, code);
		}
	});
});

describe("a measured bundle", () => {
	for (const budget of budgets) {
		it(`of ${budget.package}${budget.entry.slice(1)} ${budget.member} holds no path of this machine and imports nothing but effect and node, or nothing for an import-free one`, async () => {
			for (const bundler of BUNDLERS) {
				const at = `${budget.member} under ${bundler}`;
				const code = await Effect.runPromise(bundle(budget, bundler));
				for (const path of [ROOT, join(tmpdir(), CONSUMER_PREFIX), "node_modules"]) assert.notInclude(code, path, at);
				assertImports(code, builtManifest(budget.package), at, budget);
			}
		});
	}

	describe("without a sibling's build", () => {
		let root: string;
		beforeAll(() => {
			root = mkdtempSync(join(tmpdir(), "bundle-budgets-"));
			const write = (file: string, text: string): void => {
				mkdirSync(dirname(join(root, file)), { recursive: true });
				writeFileSync(join(root, file), text);
			};
			write("packages/a/package.json", '{ "name": "@effected/a", "dependencies": { "@effected/b": "workspace:^" } }');
			write("packages/a/dist/prod/npm/pkg/package.json", '{ "name": "@effected/a", "exports": "./index.js" }');
			write("packages/a/dist/prod/npm/pkg/index.js", 'export { x } from "@effected/b";');
			write("packages/b/package.json", '{ "name": "@effected/b", "exports": "./src/index.ts" }');
			write("packages/b/src/index.ts", "export const x = 1;");
		});
		afterAll(() => rmSync(root, { recursive: true, force: true }));

		it("fails naming the missing build, and never reads the sibling's src", async () => {
			const budget: Budget = { package: "@effected/a", entry: ".", member: "x", marker: "x", rolldown: 1, esbuild: 1 };
			for (const bundler of BUNDLERS) {
				const error = await Effect.runPromise(Effect.flip(bundle(budget, bundler, root)));
				assert.include(error.message, join("packages", "b", "dist", "prod", "npm", "pkg"));
				assert.include(error.message, "@effected/b");
			}
		});
	});
});

describe("the builds a budget needs", () => {
	it("are the budget packages and their kit dependencies, read from the manifests", () => {
		const manifests: Readonly<Record<string, unknown>> = {
			"@effected/a": {
				dependencies: { "@effected/b": "workspace:^", effect: "1" },
				devDependencies: { "@effected/z": "1" },
			},
			"@effected/b": { peerDependencies: { "@effected/c": "workspace:^" } },
			"@effected/c": { dependencies: { "@effected/a": "workspace:^" } },
		};
		assert.deepStrictEqual(
			kitClosure(["@effected/a"], (name) => manifests[name]),
			["@effected/a", "@effected/b", "@effected/c"],
		);
	});

	it("are all built before this file runs in the e2e tier", () => {
		assert.sameMembers([...budgetPackages()], [...kitClosure(budgets.map((budget) => budget.package))]);
		for (const budget of budgets) assert.include(budgetPackages(), budget.package);
		assert.include(budgetPackages(), "@effected/telemetry");
		for (const name of budgetPackages()) assert.include(buildFilters("e2e"), `--filter=${name}`);
	});
});

describe("pnpm bundle:budgets --write", () => {
	const at = (
		size: number,
		markerMissing: Measurement["markerMissing"] = [],
		absentFound: Measurement["absentFound"] = [],
	): Measurement => ({
		rolldown: size,
		esbuild: size,
		markerFound: markerMissing.length === 0,
		markerMissing,
		absentFound,
	});
	const seededAt = (budget: Budget, size: number): ReadonlyArray<number | undefined> => {
		const [rewritten] = rewriteBudgets([budget], [at(size)]);
		return BUNDLERS.map((bundler) => rewritten?.[bundler]);
	};
	const budgeted = (limit: number): Budget => ({ ...semver, rolldown: limit, esbuild: limit });

	it("seeds a new entry, which starts at 0, with 500 to 1,000 bytes of headroom", () => {
		for (const [size, limit] of [
			[1, 1000],
			[499, 1000],
			[500, 1000],
			[501, 1500],
			[48_987, 49_500],
			[49_000, 49_500],
			[49_001, 50_000],
		] as const) {
			assert.deepStrictEqual(seededAt(budgeted(0), size), [limit, limit], `${size}`);
		}
	});

	it("changes nothing when run again on the same sizes", () => {
		for (let size = 9000; size <= 10_000; size++) {
			const seeded = rewriteBudgets([budgeted(0)], [at(size)]);
			assert.deepStrictEqual(rewriteBudgets(seeded, [at(size)]), seeded, `${size}`);
		}
	});

	it("leaves a budget with 500 to 1,000 bytes of headroom alone, and rewrites one outside that band", () => {
		for (const size of [9000, 9250, 9500]) assert.deepStrictEqual(seededAt(budgeted(10_000), size), [10_000, 10_000]);
		assert.deepStrictEqual(seededAt(budgeted(10_000), 9501), [10_500, 10_500]);
		assert.deepStrictEqual(seededAt(budgeted(10_000), 8999), [9500, 9500]);
	});

	it("refuses to write when a marker is absent, since the size is not the member's", () => {
		assert.throws(
			() => rewriteBudgets([semver], [at(10, ["esbuild"])]),
			/@effected\/semver SemVer\.parse.*under esbuild/,
		);
	});

	it("refuses to write when a bundle holds an absent marker", () => {
		assert.throws(
			() => rewriteBudgets([semver], [at(10, [], [{ bundler: "esbuild", marker: "effected.semver.Range.parse" }])]),
			/@effected\/semver SemVer\.parse {2}esbuild {2}contains "effected\.semver\.Range\.parse"/,
		);
	});

	it("prints old and new for every entry, and asks for the reason only when one is raised", () => {
		const old = { ...semver, rolldown: 9500 };
		const raised = describeWrite([old], [{ ...old, rolldown: 10000 }]);
		assert.include(raised, "9500 -> 10000");
		assert.include(raised, "RAISED");
		assert.include(raised, "okf/conventions/state-the-reason-when-a-gate-count-moves.md");
		for (const to of [9500, 9000]) {
			const text = describeWrite([old], [{ ...old, rolldown: to }]);
			assert.include(text, `9500 -> ${to}`);
			assert.notInclude(text, "RAISED");
		}
	});

	it("is what formatted the committed file", () => {
		const text = readFileSync(join(ROOT, "lib/configs/bundle-budgets.json"), "utf8");
		assert.strictEqual(text, formatBudgets(budgets));
	});

	it("writes a list on one line while it fits the formatter's width, and one item a line beyond it", () => {
		const withAbsent = (markers: ReadonlyArray<string>): string =>
			formatBudgets([{ ...semver, absent: { rolldown: markers } }]);
		assert.include(withAbsent(["a", "b"]), '\n\t\t\t"rolldown": ["a", "b"]\n');
		// Three tabs of width 2, the key and the brackets leave room for a string of 98 characters in 120 columns.
		const widest = "x".repeat(98);
		assert.include(withAbsent([widest]), `\n\t\t\t"rolldown": ["${widest}"]\n`);
		assert.include(withAbsent([`${widest}x`]), `\n\t\t\t"rolldown": [\n\t\t\t\t"${widest}x"\n\t\t\t]\n`);
	});
});
