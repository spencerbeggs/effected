// Ported from @savvy-web/github-action-builder __test__/services/validation-ci.test.ts and services.test.ts, over memfs.
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, PlatformError, Schema } from "effect";
import { ActionConfig, ActionValidation, ValidationIssue, ValidationResult } from "../../src/index.js";

const CWD = "/action";

const GOOD_YML = `name: test
description: A test action
runs:
  using: node24
  main: dist/main.js
branding:
  icon: zap
  color: blue
`;

const configOf = (document: unknown = {}) => Schema.decodeUnknownSync(ActionConfig)(document);

const validate = (
	seed: Readonly<Record<string, string>>,
	document: unknown = {},
	options: { readonly ci: boolean; readonly base?: "package" | "workspace" } = { ci: false },
) =>
	ActionValidation.validate(configOf(document), CWD, { base: "package", ...options }).pipe(
		Effect.provide(MemoryFileSystem.layerWithPath(seed)),
	);

const good = { [`${CWD}/src/main.ts`]: "", [`${CWD}/action.yml`]: GOOD_YML };

const codes = (issues: ReadonlyArray<{ readonly code: string }>) => issues.map((issue) => issue.code);

describe("ActionValidation.isCI", () => {
	it("is false for an empty environment and for CI=false / CI=0", () => {
		assert.isFalse(ActionValidation.isCI({}));
		assert.isFalse(ActionValidation.isCI({ CI: "false" }));
		assert.isFalse(ActionValidation.isCI({ CI: "0" }));
	});

	it("is true for CI=true, CI=1 and GITHUB_ACTIONS=true", () => {
		assert.isTrue(ActionValidation.isCI({ CI: "true" }));
		assert.isTrue(ActionValidation.isCI({ CI: "1" }));
		assert.isTrue(ActionValidation.isCI({ GITHUB_ACTIONS: "true" }));
	});

	it("is true for another provider's marker or CONTINUOUS_INTEGRATION", () => {
		assert.isTrue(ActionValidation.isCI({ GITLAB_CI: "true" }));
		assert.isTrue(ActionValidation.isCI({ CONTINUOUS_INTEGRATION: "true" }));
	});
});

describe("ActionValidation.validate", () => {
	it.effect("passes a valid project structure", () =>
		Effect.gen(function* () {
			const result = yield* validate(good);
			assert.instanceOf(result, ValidationResult);
			assert.isTrue(result.valid);
			assert.deepStrictEqual(result.errors, []);
			assert.deepStrictEqual(result.warnings, []);
		}),
	);

	it.effect("reports a missing main entry as an error, with its path and a suggestion", () =>
		Effect.gen(function* () {
			const result = yield* validate({ [`${CWD}/action.yml`]: GOOD_YML });
			assert.isFalse(result.valid);
			assert.deepStrictEqual(codes(result.errors), ["MAIN_ENTRY_MISSING"]);
			const error = result.errors[0];
			assert.strictEqual(error?.message, "Main entry point not found: src/main.ts");
			assert.strictEqual(error?.file, "src/main.ts");
			assert.strictEqual(error?.suggestion, "Create src/main.ts or specify a different path in config");
		}),
	);

	it.effect("reads the configured main path", () =>
		Effect.gen(function* () {
			const result = yield* validate(
				{ [`${CWD}/src/run.ts`]: "", [`${CWD}/action.yml`]: GOOD_YML },
				{ entries: { main: "src/run.ts" } },
			);
			assert.deepStrictEqual(result.errors, []);
		}),
	);

	it.effect("warns on a missing action.yml, and an empty project is still valid outside strict mode", () =>
		Effect.gen(function* () {
			const result = yield* validate({ [`${CWD}/src/main.ts`]: "" });
			assert.isTrue(result.valid);
			assert.deepStrictEqual(codes(result.warnings), ["ACTION_YML_MISSING"]);
			const warning = result.warnings[0];
			assert.strictEqual(warning?.message, "action.yml not found");
			assert.strictEqual(warning?.file, `${CWD}/action.yml`);
			assert.strictEqual(warning?.suggestion, "Create action.yml to define your action metadata");
		}),
	);

	it.effect("does not read action.yml when it is not required", () =>
		Effect.gen(function* () {
			const result = yield* validate(
				{ [`${CWD}/src/main.ts`]: "", [`${CWD}/action.yml`]: ": : :\n\t" },
				{ validation: { requireActionYml: false } },
			);
			assert.isTrue(result.valid);
			assert.deepStrictEqual(result.warnings, []);
		}),
	);

	it.effect("reports broken YAML and a non-object document as syntax errors", () =>
		Effect.gen(function* () {
			const broken = yield* validate({ ...good, [`${CWD}/action.yml`]: "name: [unclosed\n" });
			assert.deepStrictEqual(codes(broken.errors), ["ACTION_YML_SYNTAX_ERROR"]);
			assert.strictEqual(broken.errors[0]?.file, `${CWD}/action.yml`);
			assert.isFalse(broken.valid);

			const scalar = yield* validate({ ...good, [`${CWD}/action.yml`]: "just a string\n" });
			assert.deepStrictEqual(codes(scalar.errors), ["ACTION_YML_SYNTAX_ERROR"]);
			assert.strictEqual(scalar.errors[0]?.message, "action.yml must be an object");
		}),
	);

	it.effect("reports a document the schema rejects", () =>
		Effect.gen(function* () {
			const result = yield* validate({
				...good,
				[`${CWD}/action.yml`]: "name: a\ndescription: b\nruns:\n  using: node20\n  main: m\n",
			});
			assert.deepStrictEqual(codes(result.errors), ["ACTION_YML_SCHEMA_ERROR"]);
			assert.include(result.errors[0]?.message ?? "", "using");
		}),
	);

	it.effect("warns on absent branding, naming what to add", () =>
		Effect.gen(function* () {
			const result = yield* validate({
				...good,
				[`${CWD}/action.yml`]: "name: a\ndescription: b\nruns:\n  using: node24\n  main: m\n",
			});
			assert.deepStrictEqual(codes(result.warnings), ["ACTION_YML_NO_BRANDING"]);
			assert.strictEqual(result.warnings[0]?.message, "No branding configuration found");
			assert.strictEqual(
				result.warnings[0]?.suggestion,
				"Add branding.icon and branding.color for better marketplace visibility",
			);
		}),
	);

	it.effect("warns on a missing icon, a missing color and an empty description", () =>
		Effect.gen(function* () {
			const noIcon = yield* validate({ ...good, [`${CWD}/action.yml`]: GOOD_YML.replace("  icon: zap\n", "") });
			assert.deepStrictEqual(codes(noIcon.warnings), ["ACTION_YML_NO_BRANDING_ICON"]);
			assert.strictEqual(noIcon.warnings[0]?.message, "Branding icon not specified");

			const noColor = yield* validate({ ...good, [`${CWD}/action.yml`]: GOOD_YML.replace("  color: blue\n", "") });
			assert.deepStrictEqual(codes(noColor.warnings), ["ACTION_YML_NO_BRANDING_COLOR"]);
			assert.strictEqual(noColor.warnings[0]?.message, "Branding color not specified");

			const descriptions = yield* validate({
				...good,
				[`${CWD}/action.yml`]: `${GOOD_YML}inputs:\n  a:\n    description: ""\noutputs:\n  b:\n    description: ""\n`,
			});
			assert.deepStrictEqual(codes(descriptions.warnings), [
				"ACTION_YML_INPUT_NO_DESCRIPTION",
				"ACTION_YML_OUTPUT_NO_DESCRIPTION",
			]);
			assert.strictEqual(descriptions.warnings[0]?.message, "Input 'a' has no description");
			assert.strictEqual(descriptions.warnings[1]?.suggestion, "Add a description for the 'b' output");
		}),
	);

	it.effect("checks worker names and worker sources", () =>
		Effect.gen(function* () {
			const reserved = yield* validate(good, { entries: { workers: { main: "src/main.ts" } } });
			assert.deepStrictEqual(codes(reserved.errors), ["WORKER_ENTRY_INVALID_NAME"]);
			assert.include(reserved.errors[0]?.message ?? "", "reserved lifecycle bundle name");

			for (const name of ["a/b", "a\\b", "..", ""]) {
				const unsafe = yield* validate(good, { entries: { workers: { [name]: "src/main.ts" } } });
				assert.deepStrictEqual(codes(unsafe.errors), ["WORKER_ENTRY_INVALID_NAME"], name);
			}

			const missing = yield* validate(good, { entries: { workers: { silk: "src/silk.ts" } } });
			assert.deepStrictEqual(codes(missing.errors), ["WORKER_ENTRY_MISSING"]);
			assert.strictEqual(missing.errors[0]?.file, "src/silk.ts");
			assert.isFalse(missing.valid);

			const present = yield* validate(
				{ ...good, [`${CWD}/src/silk.ts`]: "" },
				{ entries: { workers: { silk: "src/silk.ts" } } },
			);
			assert.deepStrictEqual(present.errors, []);

			const table = yield* validate(good, {
				entries: { workers: { silk: { source: "src/silk.ts", importCheck: false } } },
			});
			assert.deepStrictEqual(codes(table.errors), ["WORKER_ENTRY_MISSING"]);
			assert.strictEqual(table.errors[0]?.file, "src/silk.ts");
		}),
	);

	it.effect(
		"errors on an explicit pre or post whose file is missing, and takes the conventional ones as optional",
		() =>
			Effect.gen(function* () {
				const missing = yield* validate(good, { entries: { pre: "src/setup.ts", post: "src/teardown.ts" } });
				assert.isFalse(missing.valid);
				assert.deepStrictEqual(codes(missing.errors), ["ENTRY_FILE_MISSING", "ENTRY_FILE_MISSING"]);
				assert.strictEqual(missing.errors[0]?.file, "src/setup.ts");
				assert.include(missing.errors[1]?.message ?? "", "post");

				const implicit = yield* validate(good);
				assert.deepStrictEqual(implicit.errors, []);

				const present = yield* validate({ ...good, [`${CWD}/src/setup.ts`]: "" }, { entries: { pre: "src/setup.ts" } });
				assert.deepStrictEqual(present.errors, []);
			}),
	);

	it.effect("reports an unreadable maxBundleSize before any build", () =>
		Effect.gen(function* () {
			const result = yield* validate(good, { validation: { maxBundleSize: "big" } });
			assert.deepStrictEqual(codes(result.errors), ["MAX_BUNDLE_SIZE_INVALID"]);
		}),
	);

	it.effect("turns warnings invalid in strict mode, from config or from CI", () =>
		Effect.gen(function* () {
			const seed = { [`${CWD}/src/main.ts`]: "" };
			const configured = yield* validate(seed, { validation: { strict: true } });
			assert.isFalse(configured.valid);
			assert.deepStrictEqual(codes(configured.warnings), ["ACTION_YML_MISSING"]);

			const inCi = yield* validate(seed, {}, { ci: true });
			assert.isFalse(inCi.valid);

			const overridden = yield* validate(seed, { validation: { strict: false } }, { ci: true });
			assert.isTrue(overridden.valid);
		}),
	);

	it.effect("keeps an allowed warning in the result with its reason, and valid in strict mode", () =>
		Effect.gen(function* () {
			const seed = { [`${CWD}/src/main.ts`]: "" };
			const allow = { ACTION_YML_MISSING: "the manifest is generated at release" };
			const strict = yield* validate(seed, { validation: { strict: true, allow } });
			assert.isTrue(strict.valid);
			assert.deepStrictEqual(codes(strict.warnings), ["ACTION_YML_MISSING"]);
			assert.strictEqual(strict.warnings[0]?.allowed, "the manifest is generated at release");

			const relaxed = yield* validate(seed, { validation: { strict: false, allow } });
			assert.isTrue(relaxed.valid);
			assert.strictEqual(relaxed.warnings[0]?.allowed, "the manifest is generated at release");
		}),
	);

	it.effect("still fails a strict build on a warning the config does not allow", () =>
		Effect.gen(function* () {
			const seed = { [`${CWD}/src/main.ts`]: "", [`${CWD}/action.yml`]: GOOD_YML.replace("  color: blue\n", "") };
			const result = yield* validate(seed, {
				validation: { strict: true, allow: { BUNDLE_CONTROL_BYTES: "known" } },
			});
			assert.isFalse(result.valid);
			assert.deepStrictEqual(codes(result.warnings), ["ACTION_YML_NO_BRANDING_COLOR"]);
			assert.notProperty(result.warnings[0], "allowed");
		}),
	);

	it.effect("fails with the PlatformError when action.yml cannot be read", () =>
		Effect.gen(function* () {
			const error = yield* ActionValidation.validate(configOf(), CWD, { ci: false, base: "package" }).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath(good, {
						faults: {
							readFileString: (path) =>
								path.endsWith("action.yml")
									? Effect.fail(
											PlatformError.systemError({
												_tag: "PermissionDenied",
												module: "FileSystem",
												method: "readFileString",
												pathOrDescriptor: path,
											}),
										)
									: undefined,
						},
					}),
				),
				Effect.flip,
			);
			assert.strictEqual(error._tag, "PlatformError");
		}),
	);
});

describe("ActionValidation.resultOf", () => {
	const finding = (code: string) => ValidationIssue.make({ code, message: code });

	it("marks only the warnings allow names, and is valid in strict mode when every warning is allowed", () => {
		const result = ActionValidation.resultOf([], [finding("A"), finding("B")], true, { A: "why a", B: "why b" });
		assert.isTrue(result.valid);
		assert.deepStrictEqual(
			result.warnings.map((warning) => warning.allowed),
			["why a", "why b"],
		);

		const partial = ActionValidation.resultOf([], [finding("A"), finding("B")], true, { A: "why a" });
		assert.isFalse(partial.valid, "one warning that is not allowed still fails");
		assert.strictEqual(partial.warnings[0]?.allowed, "why a");
		assert.notProperty(partial.warnings[1], "allowed");
		assert.isTrue(ActionValidation.resultOf([], [finding("A"), finding("B")], false, { A: "why a" }).valid);
	});

	it("allows nothing without an allow table, and never an error", () => {
		assert.isFalse(ActionValidation.resultOf([], [finding("A")], true).valid);
		const result = ActionValidation.resultOf([finding("A")], [], true, { A: "why a" });
		assert.isFalse(result.valid);
		assert.notProperty(result.errors[0], "allowed");
	});

	it("reads allow by its own keys, and keeps a reason a warning already carries", () => {
		const inherited = ActionValidation.resultOf([], [finding("constructor"), finding("toString")], true, {});
		assert.isFalse(inherited.valid);
		assert.notProperty(inherited.warnings[0], "allowed");

		const first = ActionValidation.resultOf([], [finding("A")], true, { A: "first" });
		const again = ActionValidation.resultOf([], first.warnings, true, { A: "second" });
		assert.strictEqual(again.warnings[0]?.allowed, "first");
		assert.isTrue(ActionValidation.resultOf([], first.warnings, true).valid);
	});
});

describe("ActionValidation.checkBundleSizes", () => {
	const stats = [
		{ entry: "main", size: 2 * 1024 * 1024, outputPath: "dist/main.js" },
		{ entry: "pre", size: 1024, outputPath: "dist/pre.js" },
	];
	const configWith = (maxBundleSize?: string) =>
		configOf({ validation: maxBundleSize === undefined ? {} : { maxBundleSize } });

	it("reports nothing with no limit, or within it", () => {
		assert.deepStrictEqual(ActionValidation.checkBundleSizes(configWith(), stats), []);
		assert.deepStrictEqual(ActionValidation.checkBundleSizes(configWith("2mb"), stats), []);
	});

	it("reports each bundle past the limit, reading the unit case-insensitively", () => {
		const issues = ActionValidation.checkBundleSizes(configWith("500KB"), stats);
		assert.deepStrictEqual(codes(issues), ["MAX_BUNDLE_SIZE_EXCEEDED"]);
		assert.strictEqual(issues[0]?.file, "dist/main.js");
		assert.include(issues[0]?.message ?? "", "main");
		assert.include(issues[0]?.message ?? "", "2.0 MB");
		assert.include(issues[0]?.message ?? "", "500KB");
	});

	it("fractions and a bare byte unit parse", () => {
		assert.deepStrictEqual(codes(ActionValidation.checkBundleSizes(configWith("1.5mb"), stats)), [
			"MAX_BUNDLE_SIZE_EXCEEDED",
		]);
		assert.lengthOf(ActionValidation.checkBundleSizes(configWith("100b"), stats), 2);
	});
});

describe("ActionValidation.checkBundleBytes", () => {
	const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
	const c = (code: number): string => String.fromCodePoint(code);
	const bundle = (text: string) => ({ entry: "main", outputPath: "dist/main.js", bytes: encode(text) });

	it("reports nothing for text, tab, newline and CR included", () => {
		assert.deepStrictEqual(ActionValidation.checkBundleBytes([bundle("const a = `x\ty`;\r\nconst b = 1;\n")]), []);
		assert.deepStrictEqual(ActionValidation.checkBundleBytes([bundle(`const s = "${c(0xe000)}é";\n`)]), []);
	});

	it("names the bundle, each byte's offset, line and column, and quotes the text around it", () => {
		const text = `const a = 1;\nconst e = \`${c(0)}SLASH\${x}${c(0)}\`;\nconst f = \`${c(0x1b)}[1m\`;\n`;
		const issues = ActionValidation.checkBundleBytes([bundle(text), bundle("clean")]);
		assert.deepStrictEqual(codes(issues), ["BUNDLE_CONTROL_BYTES"]);
		const [found] = issues;
		assert.strictEqual(found?.file, "dist/main.js");
		const message = found?.message ?? "";
		assert.include(message, "Bundle 'main' holds 3 raw control bytes");
		assert.include(message, "NUL at byte 24 (line 2, column 12)");
		assert.include(message, "NUL at byte 34 (line 2, column 22)");
		assert.include(message, "U+001B at byte 49 (line 3, column 12)");
		assert.include(message, `\\x00SLASH\${x}\\x00`, "the excerpt shows each control as an escape");
		assert.include(message, "\\x0a", "a newline in the excerpt is an escape too");
		assert.notInclude(message, "\n", "so the message is one line");
		assert.notInclude(message, c(0), "the message itself holds no raw control");
		assert.isDefined(found?.suggestion);
	});

	it("counts DEL, a control outside C0 that the kit's own scan already refuses", () => {
		const issues = ActionValidation.checkBundleBytes([bundle(`const k = "${c(0x7f)}";\n`)]);
		const message = issues[0]?.message ?? "";
		assert.include(message, "holds 1 raw control byte the build could not escape,");
		assert.include(message, "U+007F at byte 11 (line 1, column 12)");
	});

	it("lists ten offsets, quotes three, and counts the rest", () => {
		const issues = ActionValidation.checkBundleBytes([bundle(`${c(1)}a`.repeat(12))]);
		const message = issues[0]?.message ?? "";
		assert.include(message, "holds 12 raw control bytes");
		assert.strictEqual(message.split(" at byte ").length - 1, 10);
		assert.strictEqual(message.split(' in "').length - 1, 3);
		assert.include(message, "; and 2 more");
	});

	it("cuts an excerpt on character boundaries", () => {
		const issues = ActionValidation.checkBundleBytes([bundle(`a${"é".repeat(40)}${c(0)}${"€".repeat(20)}`)]);
		const message = issues[0]?.message ?? "";
		assert.notInclude(message, "\uFFFD", "no multi-byte character is split");
		assert.include(message, "é\\x00€");
	});
});

describe("ActionValidation.validate externals under the workspace base", () => {
	const document = { build: { externals: ["sharp"] } };

	it.effect("warns, naming the externals and the missing node_modules", () =>
		Effect.gen(function* () {
			const result = yield* validate(good, document, { ci: false, base: "workspace" });
			const found = result.warnings.find((warning) => warning.code === "EXTERNALS_NOT_COMMITTED");
			assert.isDefined(found);
			assert.include(found?.message ?? "", "sharp");
			assert.include(found?.message ?? "", "node_modules");
			assert.isTrue(result.valid);
		}),
	);

	it.effect("is an error in strict mode", () =>
		Effect.gen(function* () {
			const result = yield* validate(good, document, { ci: true, base: "workspace" });
			assert.isFalse(result.valid);
		}),
	);

	it.effect("does not count an external that build.ignore stubs", () =>
		Effect.gen(function* () {
			const ignored = yield* validate(
				good,
				{ build: { externals: ["sharp"], ignore: ["sharp"] } },
				{ ci: false, base: "workspace" },
			);
			assert.notInclude(codes(ignored.warnings), "EXTERNALS_NOT_COMMITTED");
			const mixed = yield* validate(
				good,
				{ build: { externals: ["sharp", "canvas"], ignore: ["sharp"] } },
				{ ci: false, base: "workspace" },
			);
			const found = mixed.warnings.find((warning) => warning.code === "EXTERNALS_NOT_COMMITTED");
			assert.include(found?.message ?? "", "canvas");
			assert.notInclude(found?.message ?? "", "sharp");
		}),
	);

	it.effect("does not warn under the package base", () =>
		Effect.gen(function* () {
			const result = yield* validate(good, document, { ci: false, base: "package" });
			assert.notInclude(codes(result.warnings), "EXTERNALS_NOT_COMMITTED");
		}),
	);
});
