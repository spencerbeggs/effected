// The built rule and config modules name the lint types of the modules that
// declare them rather than carrying a copy. This file pins that each names the
// one declaration and nothing a consumer cannot import. It also pins the
// runtime half: they import those modules, never inline a second copy of them.

import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { BuiltDeclarations } from "@effected/testing/declarations";
import * as ruleExports from "../../src/LintRules.js";
import * as configExports from "../../src/MarkdownlintConfigFile.js";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
/** The npm group's package: the test pre-build refreshes it, and it is what ships. */
const BUILT = join(PACKAGE, "dist", "prod", "npm", "pkg");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

/** Each subpath, its built entry, and the names its declarations export (types included). */
const SUBPATHS = [
	{ subpath: "./LintRules", entry: "LintRules", exports: Object.keys(ruleExports) as ReadonlyArray<string> },
	{
		subpath: "./MarkdownlintConfigFile",
		entry: "MarkdownlintConfigFile",
		exports: [...Object.keys(configExports), "Resolved"] as ReadonlyArray<string>,
	},
] as const;

/** Where built JavaScript declares the LintRule class: the bundler writes `var LintRule = class …`. */
const DECLARES_LINT_RULE = /\b(?:class LintRule\b|LintRule = class\b)/;

/** Where built JavaScript declares LintConfig's functions, by the one no other module names. */
const DECLARES_LINT_CONFIG = /\bfunction merge\(/;

/** The lint types the subpaths name, the built declaration file of each, and the module that exports it. */
const LINT_TYPES = [
	{ name: "LintRule", declared: "internal/lint/rule.d.ts", module: "LintRule.d.ts" },
	{ name: "LintConfig", declared: "LintConfig.d.ts", module: "LintConfig.d.ts" },
] as const;

describe("the built subpaths", () => {
	const manifest = JSON.parse(readFileSync(join(BUILT, "package.json"), "utf8")) as {
		readonly exports?: Record<string, unknown>;
	};

	it("are exported by the published manifest", () => {
		for (const { subpath } of SUBPATHS) assert.property(manifest.exports, subpath, subpath);
	});

	const files = BuiltDeclarations.files(BUILT);
	const built = BuiltDeclarations.of(files);

	it("export exactly their own names, typed through the lint modules rather than a copy", () => {
		for (const { entry, exports } of SUBPATHS) {
			assert.deepStrictEqual(built.exportsOf(`${entry}.d.ts`), [...exports].sort(), entry);
			assert.deepStrictEqual(built.forgottenBy(`${entry}.d.ts`), [], entry);
		}
		for (const { name, declared, module } of LINT_TYPES) {
			assert.deepStrictEqual(built.filesDeclaring(name), [declared], "one declaration in the package");
			assert.deepStrictEqual(built.declarationOf(module, name), [declared], "and it is the one the module exports");
		}
	});

	it("mutation control: an extra export, a forgotten type and a copy of a lint class are each reported", () => {
		for (const { entry, exports } of SUBPATHS) {
			const dts = `${entry}.d.ts`;
			// Without `export {}`, everything a declaration file declares is exported.
			const leak =
				"\ninterface Leaked {}\nexport declare const extra: Leaked;\ndeclare class LintRule {}\nexport {};\n";
			const mutated = BuiltDeclarations.of({ ...files, [dts]: `${files[dts]}${leak}` });
			assert.deepStrictEqual(mutated.exportsOf(dts), [...exports, "extra"].sort(), entry);
			assert.deepStrictEqual(mutated.forgottenBy(dts), [`Leaked (${dts})`], entry);
			assert.deepStrictEqual(mutated.filesDeclaring("LintRule"), [dts, "internal/lint/rule.d.ts"], entry);
		}
	});

	it("import the lint modules at runtime rather than inlining them", () => {
		for (const { entry } of SUBPATHS) {
			const js = readFileSync(join(BUILT, `${entry}.js`), "utf8");
			assert.notMatch(js, DECLARES_LINT_RULE, entry);
			assert.notMatch(js, DECLARES_LINT_CONFIG, entry);
		}
		const configModule = readFileSync(join(BUILT, "MarkdownlintConfigFile.js"), "utf8");
		assert.notMatch(configModule, DECLARES_LINT_CONFIG);
		assert.include(configModule, 'import { merge } from "./LintConfig.js";');
	});

	it("build rules that are instances of the built root's LintRule", async () => {
		const root = await import(join(BUILT, "index.js"));
		const subpath = await import(join(BUILT, "LintRules.js"));
		assert.isTrue(subpath.MD009 instanceof root.LintRule.LintRule);
		assert.isTrue(subpath.all.includes(subpath.MD009));
		const findings = root.MarkdownLint.lint("text  \nmore   \n", [subpath.MD009]);
		assert.deepStrictEqual(
			findings.map((finding: { readonly lineNumber: number }) => finding.lineNumber),
			[2],
		);
	});

	it("declare LintRule and LintConfig in their own modules alone", () => {
		const declaring = (pattern: RegExp) =>
			readdirSync(BUILT, { recursive: true, encoding: "utf8" })
				.filter((file) => file.endsWith(".js"))
				.filter((file) => pattern.test(readFileSync(join(BUILT, file), "utf8")));
		assert.deepStrictEqual(declaring(DECLARES_LINT_RULE), ["internal/lint/rule.js"]);
		assert.deepStrictEqual(declaring(DECLARES_LINT_CONFIG), ["LintConfig.js"]);
	});

	it("type-check in a consumer, with `all` a real LintRule array rather than an unresolved any", () => {
		const consumer = `import type * as LintConfig from "@effected/markdown/LintConfig";
import type * as LintRule from "@effected/markdown/LintRule";
import * as LintRules from "@effected/markdown/LintRules";
import * as MarkdownLint from "@effected/markdown/MarkdownLint";
import * as MarkdownlintConfigFile from "@effected/markdown/MarkdownlintConfigFile";

export const record = (resolved: MarkdownlintConfigFile.Resolved): LintConfig.LintConfig => resolved.config;
export const read = MarkdownlintConfigFile.read("/repo/.markdownlint.json");
export const reason = (error: MarkdownlintConfigFile.MarkdownlintConfigError): string => error.reason;
export const typed: ReadonlyArray<LintRule.LintRule> = LintRules.all;
export const names: ReadonlyArray<string> = LintRules.uncovered;
export const findings = MarkdownLint.lint("# H\\n", LintRules.all);
`;
		// The live control: if LintRules' LintRule import failed to resolve, `all` would be any and assign.
		const control = `import { all } from "@effected/markdown/LintRules";
export const wrong: number = all;
`;
		// The same for MarkdownlintConfigFile: an unresolved import would make the config any.
		const configControl = `import type { Resolved } from "@effected/markdown/MarkdownlintConfigFile";
export const wrong = (resolved: Resolved): number => resolved.config;
`;
		const fixture = mkdtempSync(join(tmpdir(), "markdown-lint-subpaths-"));
		try {
			mkdirSync(join(fixture, "node_modules", "@effected"), { recursive: true });
			symlinkSync(BUILT, join(fixture, "node_modules", "@effected", "markdown"), "dir");
			for (const dependency of ["effect", "@effected/source"]) {
				symlinkSync(
					realpathSync(join(PACKAGE, "node_modules", dependency)),
					join(fixture, "node_modules", dependency),
					"dir",
				);
			}
			writeFileSync(join(fixture, "consumer.ts"), consumer);
			writeFileSync(join(fixture, "control.ts"), control);
			writeFileSync(join(fixture, "config-control.ts"), configControl);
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
					files: ["consumer.ts", "control.ts", "config-control.ts"],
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
			assert.isNotEmpty(controlLines, "live control: `all` assigned to number is reported, so the gate can fail");
			assert.isTrue(
				controlLines.some((line) => line.includes("LintRule")),
				`the control fails for the rules' type: ${controlLines.join(" | ")}`,
			);
			assert.isNotEmpty(
				lines.filter((line) => line.startsWith("config-control.ts")),
				"live control: a resolved config assigned to number is reported",
			);
		} finally {
			rmSync(fixture, { recursive: true, force: true });
		}
	}, 60_000);
});
