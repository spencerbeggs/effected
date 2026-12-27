// @module-tag e2e
/**
 * An export whose inferred type the declaration pass cannot name, through the real tsdown, tsgo and API Extractor
 * (#1593). tsgo writes `any` for it and reports nothing; the meta pass reports each such export as
 * `inferred-any-export`, fatal under CI as `ae-forgotten-export` is, and leaves an export the source annotates `any`
 * alone. Both declaration modes are covered: a rollup build is judged from its `declarations/` tree, a per-module one
 * from the published tree itself, where a declaration file the package wrote by hand also lies.
 */
import {
	cpSync,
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
import { join, resolve } from "node:path";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { WorkspaceDiscovery, WorkspaceRoot } from "@effected/workspaces";
import { Effect, Layer } from "effect";
import { Bundler } from "../../src/Bundler.js";
import type { DeclarationsMode } from "../../src/config/BuildConfig.js";
import { EffectedConfigFile } from "../../src/config/EffectedConfigFile.js";

const FIXTURE = resolve(import.meta.dirname, "../fixtures/inferred-any");
const TIMEOUT = 180_000;

const platform = Layer.merge(NodeFileSystem.layer, NodePath.layer);
const discovery = WorkspaceDiscovery.layer().pipe(
	Layer.provideMerge(WorkspaceRoot.layer),
	Layer.provideMerge(platform),
);

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/**
 * A fresh copy of the fixture workspace with `@fixture/a` linked into `p`, which declares in `mode` and ships two
 * declaration files that say `any` and that the pass did not write: one by hand, and a vendored one with its own map,
 * whose source is not shipped. Returns `p`'s directory.
 */
const makePackage = (mode: DeclarationsMode): string => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "bundler-inferred-any-")));
	roots.push(root);
	cpSync(FIXTURE, root, { recursive: true });
	const links = join(root, "packages", "p", "node_modules", "@fixture");
	mkdirSync(links, { recursive: true });
	symlinkSync(join(root, "packages", "a"), join(links, "a"));
	const cwd = join(root, "packages", "p");
	writeFileSync(join(cwd, "effected.toml"), `[package.build]\ndeclarations = "${mode}"\n`);
	mkdirSync(join(cwd, "public"));
	writeFileSync(join(cwd, "public", "ambient.d.ts"), "export const byHand: any;\n");
	writeFileSync(
		join(cwd, "public", "vendor.d.ts"),
		"export declare const vendored: any;\n//# sourceMappingURL=vendor.d.ts.map\n",
	);
	writeFileSync(
		join(cwd, "public", "vendor.d.ts.map"),
		JSON.stringify({
			version: 3,
			file: "vendor.d.ts",
			names: [],
			sources: ["../src/vendor.ts"],
			mappings: "AAAA,qBAAa",
		}),
	);
	return cwd;
};

const build = (cwd: string, ci: boolean) =>
	Effect.gen(function* () {
		const { config } = yield* EffectedConfigFile.load({ cwd });
		return yield* Bundler.build({
			cwd,
			config: config.package.build,
			bundle: config.package.bundle,
			noExe: true,
			plugins: [],
			ci,
		});
	}).pipe(Effect.provide(discovery));

interface Entry {
	readonly source: string;
	readonly level: string;
	readonly text: string;
	readonly code?: string;
	readonly ciFatal?: boolean;
	readonly file?: string;
	readonly line?: number;
}

interface Issues {
	readonly buildOk: boolean;
	readonly failure?: { readonly name?: string; readonly message: string };
	readonly warnings: ReadonlyArray<Entry>;
	readonly errors: ReadonlyArray<Entry>;
}

const readIssues = (cwd: string): Issues =>
	JSON.parse(readFileSync(join(cwd, "dist", "prod", "issues.json"), "utf-8")) as Issues;

const inferredAny = (entries: ReadonlyArray<Entry>): ReadonlyArray<Entry> =>
	entries.filter((e) => e.code === "inferred-any-export");

const named = (entries: ReadonlyArray<Entry>): ReadonlyArray<string> =>
	entries.map((e) => /"([^"]+)"/.exec(e.text)?.[1] ?? "").sort();

describe.each<{ readonly mode: DeclarationsMode; readonly tree: string }>([
	{ mode: "rollup", tree: "declarations" },
	{ mode: "modules", tree: "pkg" },
])("an export the declaration pass typed any, declarations = $mode", ({ mode, tree }) => {
	it.effect(
		"warns locally, naming each inferred export and its source file, and skips the explicit any",
		() =>
			Effect.gen(function* () {
				const cwd = makePackage(mode);
				yield* build(cwd, false);

				// The premise: tsgo wrote `any` for both inferred exports and the annotated one alike.
				const dts = readFileSync(join(cwd, "dist", "prod", "npm", tree, "index.d.ts"), "utf-8");
				assert.match(dts, /declare const made: any;/);
				assert.match(dts, /declare const deliberate: any;/);

				assert.isTrue(existsSync(join(cwd, "dist", "prod", "npm", "pkg", "ambient.d.ts")));

				const issues = readIssues(cwd);
				assert.strictEqual(issues.buildOk, true);
				const found = inferredAny(issues.warnings);
				assert.deepStrictEqual(named(found), ["made", "remake"]);
				for (const entry of found) {
					assert.strictEqual(entry.level, "warn");
					assert.strictEqual(entry.ciFatal, true);
					assert.match(entry.file ?? "", /src\/index\.ts$/);
					assert.isNumber(entry.line);
				}
				assert.deepStrictEqual(inferredAny(issues.errors), []);
			}),
		TIMEOUT,
	);

	it.effect(
		"fails a CI build with an error naming each inferred export",
		() =>
			Effect.gen(function* () {
				const cwd = makePackage(mode);
				const failure = yield* Effect.flip(build(cwd, true));
				assert.strictEqual(failure._tag, "BundlerError");

				const issues = readIssues(cwd);
				assert.strictEqual(issues.buildOk, false);
				assert.strictEqual(issues.failure?.name, "MetaGenerationError");
				const found = inferredAny(issues.errors);
				assert.deepStrictEqual(named(found), ["made", "remake"]);
				for (const entry of found) {
					assert.strictEqual(entry.level, "error");
					assert.isUndefined(entry.ciFatal);
					assert.match(entry.file ?? "", /src\/index\.ts$/);
				}
				assert.deepStrictEqual(inferredAny(issues.warnings), []);
			}),
		TIMEOUT,
	);

	it.effect(
		"passes a CI build whose only any-typed exports are in declaration files the pass did not write",
		() =>
			Effect.gen(function* () {
				const cwd = makePackage(mode);
				writeFileSync(join(cwd, "src", "index.ts"), "/** One. @public */\nexport const one = 1;\n");
				yield* build(cwd, true);
				assert.isTrue(existsSync(join(cwd, "dist", "prod", "npm", "pkg", "vendor.d.ts")));
				const issues = readIssues(cwd);
				assert.strictEqual(issues.buildOk, true);
				assert.deepStrictEqual(inferredAny([...issues.errors, ...issues.warnings]), []);
			}),
		TIMEOUT,
	);
});
