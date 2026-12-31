import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import type { ModuleGraphRead } from "@effected/testing";
import { ModuleGraph } from "@effected/testing";
import { BuiltDeclarations } from "@effected/testing/declarations";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The build: the test pre-build refreshes it, and its graph is the one a consumer installs, so no chunk can leak an engine. */
const BUILT = join(PACKAGE, "dist", "prod", "npm", "pkg");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

/** The three format engines, each an optional peer reachable from its own codec module only. */
const ENGINES = ["@effected/jsonc", "@effected/toml", "@effected/yaml"] as const;

/** Each codec module, which exports one codec of its own name, and the one engine module it may load. */
const CODECS = [
	{ codec: "JsonFrontmatter", engine: "@effected/jsonc/Jsonc" },
	{ codec: "TomlFrontmatter", engine: "@effected/toml/Toml" },
	{ codec: "YamlFrontmatter", engine: "@effected/yaml/Yaml" },
] as const;

/** The bare (package) specifiers every module reachable from `entry` loads, transitively, sorted. */
const packagesReachedFrom = (entry: string, read?: ModuleGraphRead): ReadonlyArray<string> =>
	ModuleGraph.walk(entry, read === undefined ? {} : { read }).packages;

/** The `@effected/*` packages among `packages`: `effect` and its subpaths are always allowed. */
const kitPackages = (packages: ReadonlyArray<string>): ReadonlyArray<string> =>
	packages.filter((name) => name.startsWith("@effected/"));

/** What `packages` holds of `engine`, from its root or from one of its modules. */
const engineReached = (packages: ReadonlyArray<string>, engine: string): ReadonlyArray<string> =>
	packages.filter((name) => name === engine || name.startsWith(`${engine}/`));

describe("the built module graph", () => {
	it("keeps the root entry off every frontmatter engine: it reaches @effected/source, @effected/telemetry and effect only", () => {
		const reached = packagesReachedFrom(join(BUILT, "index.js"));
		assert.include(reached, "effect", "the control: the root graph was walked");
		assert.deepStrictEqual(kitPackages(reached), [
			"@effected/source/ByteOrderMark",
			"@effected/source/LineEnding",
			"@effected/source/LineIndex",
			"@effected/source/SourceEdit",
			"@effected/telemetry/SpanSeal",
		]);
		for (const engine of ENGINES) assert.deepStrictEqual(engineReached(reached, engine), [], engine);
	});

	it("keeps the parser-free MarkdownStringify off every frontmatter engine too", () => {
		const reached = packagesReachedFrom(join(BUILT, "MarkdownStringify.js"));
		for (const engine of ENGINES) assert.deepStrictEqual(engineReached(reached, engine), [], engine);
	});

	it("lets each codec module reach its own engine and no other", () => {
		for (const { codec, engine } of CODECS) {
			const reached = packagesReachedFrom(join(BUILT, `${codec}.js`));
			assert.deepStrictEqual(
				kitPackages(reached),
				[engine, "@effected/source/SourceEdit", "@effected/telemetry/SpanSeal"].sort(),
				codec,
			);
		}
	});

	it("mutation control: an engine reached transitively, through a lazy import, is found; one in a comment is not", () => {
		const files: Record<string, string> = {
			"/pkg/index.js": '/** import { Yaml } from "@effected/yaml" */\nexport { A } from "./a.js";\nimport "effect";',
			"/pkg/a.js": 'export const A = () => import("./b.js");',
			"/pkg/b.js": 'import { Toml } from "@effected/toml";\nexport const B = Toml;',
		};
		const read = ModuleGraph.files(files);
		assert.deepStrictEqual(packagesReachedFrom("/pkg/index.js", read), ["@effected/toml", "effect"]);
	});

	it("mutation control: an engine is found by its root and by a module subpath, and not by a longer package name", () => {
		const read = ModuleGraph.files({
			"/pkg/index.js":
				'import "@effected/jsonc";\nimport * as Jsonc from "@effected/jsonc/Jsonc";\nimport "@effected/jsonc-extra";',
		});
		assert.deepStrictEqual(engineReached(packagesReachedFrom("/pkg/index.js", read), "@effected/jsonc"), [
			"@effected/jsonc",
			"@effected/jsonc/Jsonc",
		]);
	});
});

describe("the published manifest", () => {
	const manifest = JSON.parse(readFileSync(join(BUILT, "package.json"), "utf8")) as {
		readonly exports?: Record<string, unknown>;
		readonly peerDependencies?: Record<string, string>;
		readonly peerDependenciesMeta?: Record<string, { readonly optional?: boolean }>;
	};

	it("exports one subpath per frontmatter codec", () => {
		for (const { codec } of CODECS) {
			assert.property(manifest.exports, `./${codec}`, codec);
			assert.isTrue(existsSync(join(BUILT, `${codec}.js`)), `${codec} is built`);
		}
		for (const retired of ["./json", "./toml", "./yaml", "./stringify", "./internal/node"]) {
			assert.notProperty(manifest.exports, retired, retired);
		}
	});

	it("marks the three engines optional and keeps effect required", () => {
		for (const engine of ENGINES) {
			assert.property(manifest.peerDependencies, engine, `${engine} is still a peer`);
			assert.isTrue(manifest.peerDependenciesMeta?.[engine]?.optional === true, `${engine} is optional`);
		}
		assert.property(manifest.peerDependencies, "effect");
		assert.isUndefined(manifest.peerDependenciesMeta?.effect, "effect is required");
	});
});

describe("the built codec declarations", () => {
	const files = BuiltDeclarations.files(BUILT);
	const built = BuiltDeclarations.of(files);

	it("export exactly their codec, tagged @public, typed through MarkdownFrontmatter rather than a copy", () => {
		for (const { codec } of CODECS) {
			const dts = `${codec}.d.ts`;
			assert.deepStrictEqual(built.exportsOf(dts), [codec], codec);
			assert.deepStrictEqual(built.untaggedBy(dts, "public"), [], codec);
			assert.deepStrictEqual(built.forgottenBy(dts), [], codec);
		}
		assert.deepStrictEqual(
			built.filesDeclaring("Codec"),
			["MarkdownFrontmatter.d.ts"],
			"one declaration in the package",
		);
		assert.deepStrictEqual(
			built.declarationOf("MarkdownFrontmatter.d.ts", "Codec"),
			["MarkdownFrontmatter.d.ts"],
			"and it is the module's own",
		);
	});

	it("mutation control: an extra export, a lost tag, a forgotten type and a copy of the interface are each reported", () => {
		for (const { codec } of CODECS) {
			const dts = `${codec}.d.ts`;
			const [module = ""] = built.declarationOf(dts, codec);
			const mutated = (text: string) => BuiltDeclarations.of({ ...files, [module]: `${files[module]}\n${text}` });
			const extra = BuiltDeclarations.of({ ...files, [dts]: `${files[dts]}\nexport declare const extra: number;` });
			assert.deepStrictEqual(extra.exportsOf(dts), [codec, "extra"], codec);
			assert.deepStrictEqual(extra.untaggedBy(dts), ["extra"], codec);
			const leaked = mutated(`interface Leaked {}\nexport interface ${codec} { readonly leaked: Leaked }\nexport {};`);
			assert.deepStrictEqual(leaked.forgottenBy(dts), [`Leaked (${module})`], codec);
			assert.deepStrictEqual(
				mutated("interface Codec {}").filesDeclaring("Codec"),
				["MarkdownFrontmatter.d.ts", module].sort(),
				codec,
			);
		}
	});

	it("type-check in a consumer, with each codec a real Codec rather than an unresolved any", () => {
		const consumer = `import { MarkdownFrontmatter } from "@effected/markdown";
import { JsonFrontmatter } from "@effected/markdown/JsonFrontmatter";
import { TomlFrontmatter } from "@effected/markdown/TomlFrontmatter";
import { YamlFrontmatter } from "@effected/markdown/YamlFrontmatter";
import { Schema } from "effect";

const Post = Schema.Struct({ title: Schema.String });
export const decoders = [JsonFrontmatter, TomlFrontmatter, YamlFrontmatter].map((codec) =>
	MarkdownFrontmatter.decodeWith(Post, codec),
);
`;
		// The live control: if a module's Codec import failed to resolve, the codec would be any and assign.
		const control = `import { TomlFrontmatter } from "@effected/markdown/TomlFrontmatter";
export const wrong: number = TomlFrontmatter;
`;
		const fixture = mkdtempSync(join(tmpdir(), "markdown-subpaths-"));
		try {
			mkdirSync(join(fixture, "node_modules", "@effected"), { recursive: true });
			symlinkSync(BUILT, join(fixture, "node_modules", "@effected", "markdown"), "dir");
			for (const name of ["effect", "@effected/source"]) {
				symlinkSync(realpathSync(join(PACKAGE, "node_modules", name)), join(fixture, "node_modules", name), "dir");
			}
			writeFileSync(join(fixture, "consumer.ts"), consumer);
			writeFileSync(join(fixture, "control.ts"), control);
			writeFileSync(
				join(fixture, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						strict: true,
						exactOptionalPropertyTypes: true,
						module: "nodenext",
						moduleResolution: "nodenext",
						target: "es2022",
						noEmit: true,
						skipLibCheck: true,
						types: [],
					},
					files: ["consumer.ts", "control.ts"],
				}),
			);
			const result = spawnSync(TSC, ["-p", "."], { cwd: fixture, encoding: "utf8" });
			const lines = `${result.stdout}${result.stderr}`
				.split("\n")
				.map((line) => line.trim())
				.filter((line) => line !== "");
			assert.deepStrictEqual(
				lines.filter((line) => line.startsWith("consumer.ts")),
				[],
			);
			const controlLines = lines.filter((line) => line.startsWith("control.ts"));
			assert.isNotEmpty(controlLines, "live control: a codec assigned to number is reported, so the gate can fail");
			assert.isTrue(
				controlLines.some((line) => line.includes("'Codec'")),
				`the control fails for the codec's type: ${controlLines.join(" | ")}`,
			);
		} finally {
			rmSync(fixture, { recursive: true, force: true });
		}
	}, 60_000);
});
