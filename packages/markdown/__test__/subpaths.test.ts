import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..");
/** The build: the test pre-build refreshes it, and its graph is the one a consumer installs, so no chunk can leak an engine. */
const BUILT = join(PACKAGE, "dist", "prod", "npm", "pkg");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

/** The three format engines, each an optional peer reachable from its own codec subpath only. */
const ENGINES = ["@effected/jsonc", "@effected/toml", "@effected/yaml"] as const;

/** Each codec subpath, its built entry, the codec it exports and the one engine it may load. */
const SUBPATHS = [
	{ subpath: "./json", entry: "json", codec: "JsonFrontmatter", engine: "@effected/jsonc" },
	{ subpath: "./toml", entry: "toml", codec: "TomlFrontmatter", engine: "@effected/toml" },
	{ subpath: "./yaml", entry: "yaml", codec: "YamlFrontmatter", engine: "@effected/yaml" },
] as const;

/** Reads a module's text; the real graph reads the disk, the mutation control reads a map. */
type Read = (file: string) => string;
const readDisk: Read = (file) => readFileSync(file, "utf8");

/** Line comments, then block comments, removed, so a TSDoc example's `import … from "…"` is not an edge. */
const stripComments = (text: string): string => text.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");

/** Every specifier a module loads: static imports, re-exports, side-effect imports and `import("<literal>")`. */
const specifiersOf = (text: string): ReadonlyArray<string> =>
	[...stripComments(text).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"']+)\1/g)].map(
		(match) => match[2] ?? "",
	);

/** The bare (package) specifiers every module reachable from `entry` loads, transitively, sorted. */
const packagesReachedFrom = (entry: string, read: Read = readDisk): ReadonlyArray<string> => {
	const seen = new Set<string>();
	const packages = new Set<string>();
	const queue = [entry];
	while (queue.length > 0) {
		const file = queue.pop();
		if (file === undefined || seen.has(file)) continue;
		seen.add(file);
		for (const specifier of specifiersOf(read(file))) {
			if (specifier.startsWith(".")) queue.push(resolve(dirname(file), specifier));
			else packages.add(specifier);
		}
	}
	return [...packages].sort();
};

/** The `@effected/*` packages among `packages`: `effect` and its subpaths are always allowed. */
const kitPackages = (packages: ReadonlyArray<string>): ReadonlyArray<string> =>
	packages.filter((name) => name.startsWith("@effected/"));

describe("the built module graph", () => {
	it("keeps the root entry off every frontmatter engine: it reaches @effected/source and effect only", () => {
		const reached = packagesReachedFrom(join(BUILT, "index.js"));
		assert.include(reached, "effect", "the control: the root graph was walked");
		assert.deepStrictEqual(kitPackages(reached), ["@effected/source"]);
		for (const engine of ENGINES) assert.notInclude(reached, engine, engine);
	});

	it("keeps the parser-free ./stringify entry off every frontmatter engine too", () => {
		const reached = packagesReachedFrom(join(BUILT, "stringify.js"));
		for (const engine of ENGINES) assert.notInclude(reached, engine, engine);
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
		const read: Read = (file) => files[file] ?? "";
		assert.deepStrictEqual(packagesReachedFrom("/pkg/index.js", read), ["@effected/toml", "effect"]);
	});
});

describe("the published manifest", () => {
	const manifest = JSON.parse(readFileSync(join(BUILT, "package.json"), "utf8")) as {
		readonly exports?: Record<string, unknown>;
		readonly peerDependencies?: Record<string, string>;
		readonly peerDependenciesMeta?: Record<string, { readonly optional?: boolean }>;
	};

	it("exports one subpath per frontmatter codec", () => {
		for (const { subpath } of SUBPATHS) assert.property(manifest.exports, subpath, subpath);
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

/** A top-level declaration in a rolled-up `.d.ts`: whether the line exports it, and its name. */
const TOP_LEVEL_DECLARATION =
	/^(export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:class|interface|type|const|let|var|function|enum|namespace)\s+([A-Za-z_$][\w$]*)/gm;

describe("the built codec declarations", () => {
	it("export exactly their codec, tagged @public, typed through the root rather than a copy", () => {
		for (const { entry, codec } of SUBPATHS) {
			const dts = readFileSync(join(BUILT, `${entry}.d.ts`), "utf8");
			const declarations = [...dts.matchAll(TOP_LEVEL_DECLARATION)];
			// Every top-level declaration is the exported codec: an unexported one is what the scoped
			// ae-forgotten-export suppression in effected.toml would otherwise hide.
			assert.deepStrictEqual(
				declarations.map((match) => [match[1] !== undefined, match[2]]),
				[[true, codec]],
				entry,
			);
			assert.include(dts, 'import { FrontmatterCodec } from "@effected/markdown";', `${entry} names the root's type`);
			assert.match(dts, new RegExp(`@public\\s*\\*/\\s*export declare const ${codec}:`), `${entry} is tagged`);
		}
	});

	it("type-check in a consumer, with each codec a real FrontmatterCodec rather than an unresolved any", () => {
		const consumer = `import { MarkdownFrontmatter } from "@effected/markdown";
import { JsonFrontmatter } from "@effected/markdown/json";
import { TomlFrontmatter } from "@effected/markdown/toml";
import { YamlFrontmatter } from "@effected/markdown/yaml";
import { Schema } from "effect";

const Post = Schema.Struct({ title: Schema.String });
export const decoders = [JsonFrontmatter, TomlFrontmatter, YamlFrontmatter].map((codec) =>
	MarkdownFrontmatter.schema(Post, codec),
);
`;
		// The live control: if a subpath's FrontmatterCodec import failed to resolve, the codec would be any and assign.
		const control = `import { TomlFrontmatter } from "@effected/markdown/toml";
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
				controlLines.some((line) => line.includes("FrontmatterCodec")),
				`the control fails for the codec's type: ${controlLines.join(" | ")}`,
			);
		} finally {
			rmSync(fixture, { recursive: true, force: true });
		}
	}, 60_000);
});
