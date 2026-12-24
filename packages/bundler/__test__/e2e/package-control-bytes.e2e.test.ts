// @module-tag e2e
/**
 * Control characters in a published package (#1820). Rolldown prints some of them raw in a string, a template and a
 * literal type, minified or not. The build writes each as an escape in every `.js`, `.cjs` and declaration file, and
 * warns about what it cannot escape.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";
import { buildTargetGroups } from "../../src/passes/build-target-groups.js";

const TIMEOUT = 120_000;
const c = (code: number): string => String.fromCodePoint(code);

const PACKAGE = {
	name: "@fixture/control-bytes",
	version: "1.0.0",
	private: true,
	type: "module",
	exports: { ".": "./src/index.ts" },
	publishConfig: { access: "public" },
};
const TSCONFIG = {
	compilerOptions: {
		module: "nodenext",
		moduleResolution: "nodenext",
		target: "es2023",
		strict: true,
		skipLibCheck: true,
		types: [],
		declarationMap: true,
	},
};

const everyControl = `${Array.from({ length: 32 }, (_, code) => `\\x${code.toString(16).padStart(2, "0")}`).join("")}\\x7f`;

/** Controls in each place a chunk can carry one that has an escape. */
const CONTROLS = `const NUL = String.fromCodePoint(0);
/** @public */
export const csi = "\\x1b[";
/** @public */
export type Mark = "\\x02" | \`a\\x03\${string}\`;
/** @public */
export const mark: Mark = "\\x02";
/** @public */
export const every = "${everyControl}";
/** @public */
export const run = (input: string): ReadonlyArray<string> => [
	\`\${input}\\x01\${NUL}1\`,
	input.replace(/[\\x01-\\x1f${c(1)}]/g, "-"),
	String.raw\`\${"\\x04"}\`,
];
`;

/** Uses a package whose `src` holds `files`, removed afterwards. tsgo keys its project by realpath. */
const withPackage = <A, E>(
	files: Readonly<Record<string, string>>,
	use: (cwd: string) => Effect.Effect<A, E, NodeServices.NodeServices>,
): Effect.Effect<A, E> =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const cwd = realpathSync(mkdtempSync(join(tmpdir(), "bundler-control-bytes-")));
			const all = { "package.json": JSON.stringify(PACKAGE), "tsconfig.json": JSON.stringify(TSCONFIG), ...files };
			for (const [name, text] of Object.entries(all)) {
				mkdirSync(dirname(join(cwd, name)), { recursive: true });
				writeFileSync(join(cwd, name), text);
			}
			return cwd;
		}),
		use,
		(cwd) => Effect.sync(() => rmSync(cwd, { recursive: true, force: true })),
	).pipe(Effect.provide(NodeServices.layer));

const build = (cwd: string, minify: boolean, ci = false) =>
	Bundler.build({
		cwd,
		config: Schema.decodeUnknownSync(PackageBuildConfig)({
			minify,
			format: ["esm", "cjs"],
			looseFiles: { "loose.cjs": "./src/loose.ts" },
		}),
		bundle: undefined,
		noExe: true,
		plugins: [],
		ci,
	});

const pkgOf = (cwd: string): string => join(cwd, "dist", "prod", "npm", "pkg");

/** The offset of every raw control byte in `file` but tab, LF and CR. */
const rawControls = (file: string): ReadonlyArray<number> =>
	[...readFileSync(file)].flatMap((byte, at) =>
		(byte < 0x20 && ![0x09, 0x0a, 0x0d].includes(byte)) || byte === 0x7f ? [at] : [],
	);

/** Each published file that holds a raw control byte, with the offsets. */
const leftIn = (pkg: string): Readonly<Record<string, ReadonlyArray<number>>> =>
	Object.fromEntries(
		readdirSync(pkg)
			.sort()
			.map((file) => [file, rawControls(join(pkg, file))] as const)
			.filter(([, offsets]) => offsets.length > 0),
	);

/** The module's values in a fresh Node, so nothing but Node reads the file. */
const valuesOf = (file: string): unknown => {
	const program = `const { csi, mark, every, run } = await import(${JSON.stringify(pathToFileURL(file).href)});
process.stdout.write(JSON.stringify({ csi, mark, every, ran: run("a\\x01b\\x1f") }));`;
	return JSON.parse(
		execFileSync(process.execPath, ["--input-type=module", "-e", program], {
			encoding: "utf8",
			env: { PATH: process.env.PATH ?? "" },
		}),
	);
};

interface Issues {
	readonly buildOk: boolean;
	readonly warnings: ReadonlyArray<{
		readonly source: string;
		readonly level: string;
		readonly code?: string;
		readonly ciFatal?: boolean;
		readonly text: string;
	}>;
}
const issuesOf = (path: string): Issues => JSON.parse(readFileSync(path, "utf8")) as Issues;

for (const minify of [true, false]) {
	describe(`control characters in ${minify ? "a minified" : "an unminified"} package`, () => {
		it.effect(
			"are written as escapes that keep every value, in the JS and the declarations",
			() =>
				withPackage({ "src/index.ts": CONTROLS, "src/loose.ts": CONTROLS }, (cwd) =>
					Effect.gen(function* () {
						const result = yield* build(cwd, minify);
						const pkg = pkgOf(cwd);
						assert.includeMembers(readdirSync(pkg), [
							"index.js",
							"index.cjs",
							"index.d.ts",
							"index.d.cts",
							"loose.cjs",
						]);
						assert.deepStrictEqual(leftIn(pkg), {});
						assert.deepStrictEqual(
							issuesOf(result.issuesPath).warnings.filter((warning) => warning.code === "bundle-control-bytes"),
							[],
						);

						const every = [...Array.from({ length: 32 }, (_, code) => c(code)), c(0x7f)].join("");
						const want = {
							csi: `${c(0x1b)}[`,
							mark: c(2),
							every,
							ran: [`a${c(1)}b${c(0x1f)}${c(1)}${c(0)}1`, "a-b-", c(4)],
						};
						for (const file of ["index.js", "index.cjs", "loose.cjs"]) {
							assert.deepStrictEqual(valuesOf(join(pkg, file)), want, file);
						}
						assert.include(readFileSync(join(pkg, "index.d.ts"), "utf8"), String.raw`csi = "\x1b["`);
					}),
				),
			TIMEOUT,
		);

		it.effect(
			"warn where they have no escape, and fail no build, CI's included",
			() =>
				withPackage(
					{
						"src/index.ts": `/*! license ${c(0x1e)} text */
/** @public */
export const raw = (input: string): string => String.raw\`a${c(1)}\${input}\`;
`,
						"src/loose.ts": "export const none = 1;\n",
					},
					(cwd) =>
						Effect.gen(function* () {
							const result = yield* build(cwd, minify, true);
							const issues = issuesOf(result.issuesPath);
							assert.isTrue(issues.buildOk);
							const left = leftIn(pkgOf(cwd));
							assert.includeMembers(Object.keys(left), ["index.js", "index.cjs"]);

							const found = issues.warnings.filter((warning) => warning.code === "bundle-control-bytes");
							// Each warning names a published file and the offsets that file holds, not an earlier pass's copy of it.
							assert.deepStrictEqual(
								Object.fromEntries(
									found.map(({ text }) => [
										/^"([^"]+)"/.exec(text)?.[1] ?? "",
										Array.from(text.matchAll(/at byte (\d+)/g), (match) => Number(match[1])),
									]),
								),
								left,
							);
							for (const warning of found) {
								assert.strictEqual(warning.source, "rolldown");
								assert.strictEqual(warning.level, "warn");
								assert.isUndefined(warning.ciFatal);
							}
						}),
				),
			TIMEOUT,
		);
	});
}

describe("the source map of a package", () => {
	it.effect(
		"still finds what follows an escape in the JS",
		() =>
			withPackage(
				{
					"src/index.ts":
						'export const f = (x: string) => x.replace("\\x01\\x02", "probe-one").replace("\\x7f", "probe-two");\n',
				},
				(cwd) =>
					Effect.gen(function* () {
						// Only the dev group writes a JS source map.
						yield* buildTargetGroups({
							cwd,
							version: "1.0.0",
							entry: { index: "./src/index.ts" },
							tsconfigPath: join(cwd, "tsconfig.json"),
							groups: [{ id: "dev", name: PACKAGE.name }],
							devManifest: "preserve",
							emitDts: false,
						});
						const pkg = join(cwd, "dist", "dev", "pkg");
						const lines = readFileSync(join(pkg, "index.js"), "utf8").split("\n");
						const source = readFileSync(join(cwd, "src", "index.ts"), "utf8");
						assert.deepStrictEqual(leftIn(pkg), {});
						const map = new SourceMap(JSON.parse(readFileSync(join(pkg, "index.js.map"), "utf8")));
						for (const probe of ['"probe-one"', '"probe-two"']) {
							const line = lines.findIndex((text) => text.includes(probe));
							const column = (lines[line] ?? "").indexOf(probe);
							assert.deepInclude(
								map.findEntry(line, column),
								{ generatedColumn: column, originalLine: 0, originalColumn: source.indexOf(probe) },
								probe,
							);
						}
					}),
			),
		TIMEOUT,
	);

	it.effect(
		"still finds what follows an escape in a declaration",
		() =>
			withPackage(
				{
					"src/index.ts":
						'export interface Probe { readonly a: 1 }\nexport const pair: readonly ["\\x01\\x02", Probe] = ["\\x01\\x02", { a: 1 }];\n',
				},
				(cwd) =>
					Effect.gen(function* () {
						yield* buildTargetGroups({
							cwd,
							version: "1.0.0",
							entry: { index: "./src/index.ts" },
							tsconfigPath: join(cwd, "tsconfig.json"),
							groups: [{ id: "npm", name: PACKAGE.name }],
							devManifest: "preserve",
						});
						const pkg = pkgOf(cwd);
						const lines = readFileSync(join(pkg, "index.d.ts"), "utf8").split("\n");
						const source = readFileSync(join(cwd, "src", "index.ts"), "utf8").split("\n");
						assert.deepStrictEqual(leftIn(pkg), {});
						const map = new SourceMap(JSON.parse(readFileSync(join(pkg, "index.d.ts.map"), "utf8")));
						const line = lines.findIndex((text) => text.includes(", Probe]"));
						const column = (lines[line] ?? "").indexOf("Probe]");
						assert.deepInclude(map.findEntry(line, column), {
							generatedColumn: column,
							originalLine: 1,
							originalColumn: (source[1] ?? "").indexOf("Probe]"),
						});
					}),
			),
		TIMEOUT,
	);
});
