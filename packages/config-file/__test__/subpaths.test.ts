import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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

/** The three format engines, each an optional peer reachable from its own subpath only. */
const ENGINES = ["@effected/jsonc", "@effected/toml", "@effected/yaml"] as const;

/** Each codec subpath, its built entry, the codec it exports and the one engine module it may load. */
const SUBPATHS = [
	{ subpath: "./jsonc", entry: "jsonc", codec: "JsoncCodec", engine: "@effected/jsonc/Jsonc" },
	{ subpath: "./toml", entry: "toml", codec: "TomlCodec", engine: "@effected/toml/Toml" },
	{ subpath: "./yaml", entry: "yaml", codec: "YamlCodec", engine: "@effected/yaml/Yaml" },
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
	it("keeps the root entry off every format engine: it reaches @effected/files, @effected/telemetry, @effected/walker and effect only", () => {
		const reached = packagesReachedFrom(join(BUILT, "index.js"));
		assert.include(reached, "effect", "the control: the root graph was walked");
		assert.deepStrictEqual(kitPackages(reached), [
			"@effected/files/AtomicFile",
			"@effected/telemetry/SpanSeal",
			"@effected/walker/Walker",
		]);
		for (const engine of ENGINES) assert.deepStrictEqual(engineReached(reached, engine), [], engine);
	});

	it("lets each codec subpath reach its own engine and no other", () => {
		for (const { entry, engine } of SUBPATHS) {
			const reached = packagesReachedFrom(join(BUILT, `${entry}.js`));
			assert.deepStrictEqual(kitPackages(reached), [engine], entry);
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

	it("exports one subpath per non-JSON codec", () => {
		for (const { subpath } of SUBPATHS) assert.property(manifest.exports, subpath, subpath);
	});

	it("marks the three engines optional and keeps the peers the root reaches required", () => {
		for (const engine of ENGINES) {
			assert.property(manifest.peerDependencies, engine, `${engine} is still a peer`);
			assert.isTrue(manifest.peerDependenciesMeta?.[engine]?.optional === true, `${engine} is optional`);
		}
		// The root's resolvers reach @effected/walker, and walker peers on @effected/glob: both stay required.
		for (const required of ["@effected/walker", "@effected/glob", "effect"]) {
			assert.property(manifest.peerDependencies, required, required);
			assert.isUndefined(manifest.peerDependenciesMeta?.[required], `${required} is required`);
		}
	});
});

describe("the built codec declarations", () => {
	const files = BuiltDeclarations.files(BUILT);
	const built = BuiltDeclarations.of(files);

	it("export exactly their codec, tagged @public, typed through the root rather than a copy", () => {
		for (const { entry, codec } of SUBPATHS) {
			const dts = `${entry}.d.ts`;
			assert.deepStrictEqual(built.exportsOf(dts), [codec], entry);
			assert.deepStrictEqual(built.untaggedBy(dts, "public"), [], entry);
			assert.deepStrictEqual(built.forgottenBy(dts), [], entry);
		}
		assert.deepStrictEqual(built.filesDeclaring("ConfigCodec"), ["ConfigCodec.d.ts"], "one declaration in the package");
		assert.deepStrictEqual(
			built.declarationOf("index.d.ts", "ConfigCodec"),
			["ConfigCodec.d.ts"],
			"and it is the root's",
		);
	});

	it("mutation control: an extra export, a lost tag, a forgotten type and a copy of the root's are each reported", () => {
		for (const { entry, codec } of SUBPATHS) {
			const dts = `${entry}.d.ts`;
			const [module = ""] = built.declarationOf(dts, codec);
			const mutated = (text: string) => BuiltDeclarations.of({ ...files, [module]: `${files[module]}\n${text}` });
			const extra = BuiltDeclarations.of({ ...files, [dts]: `${files[dts]}\nexport declare const extra: number;` });
			assert.deepStrictEqual(extra.exportsOf(dts), [codec, "extra"], entry);
			assert.deepStrictEqual(extra.untaggedBy(dts), ["extra"], entry);
			const leaked = mutated(`interface Leaked {}\nexport interface ${codec} { readonly leaked: Leaked }`);
			assert.deepStrictEqual(leaked.forgottenBy(dts), [`Leaked (${module})`], entry);
			assert.deepStrictEqual(
				mutated("interface ConfigCodec {}").filesDeclaring("ConfigCodec"),
				["ConfigCodec.d.ts", module].sort(),
				entry,
			);
		}
	});

	it("type-check in a consumer, with each codec a real ConfigCodec rather than an unresolved any", () => {
		const consumer = `import { ConfigFile, JsonCodec } from "@effected/config-file";
import { JsoncCodec } from "@effected/config-file/jsonc";
import { TomlCodec } from "@effected/config-file/toml";
import { YamlCodec } from "@effected/config-file/yaml";
import { Schema } from "effect";

const Shape = Schema.Struct({ port: Schema.Number });
export const reads = [JsonCodec, JsoncCodec, TomlCodec, YamlCodec].map((codec) =>
	ConfigFile.read("config", { schema: Shape, codec }),
);
`;
		// The live control: if a subpath's ConfigCodec import failed to resolve, the codec would be any and assign.
		const control = `import { JsoncCodec } from "@effected/config-file/jsonc";
export const wrong: number = JsoncCodec;
`;
		const fixture = mkdtempSync(join(tmpdir(), "config-file-subpaths-"));
		try {
			mkdirSync(join(fixture, "node_modules", "@effected"), { recursive: true });
			symlinkSync(BUILT, join(fixture, "node_modules", "@effected", "config-file"), "dir");
			symlinkSync(
				realpathSync(join(PACKAGE, "node_modules", "effect")),
				join(fixture, "node_modules", "effect"),
				"dir",
			);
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
				controlLines.some((line) => line.includes("ConfigCodec")),
				`the control fails for the codec's type: ${controlLines.join(" | ")}`,
			);
		} finally {
			rmSync(fixture, { recursive: true, force: true });
		}
	}, 60_000);
});
