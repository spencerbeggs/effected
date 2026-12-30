// YamlLint + YamlLint.Config (#129): rule-aware config validation
// (parse-validity locked always-on), severity resolution and precedence,
// lint() ordering, custom-rule registration, and the surgical fix pipeline
// (comment-safe by construction via YamlEdit.applyAll, overlap-dropping,
// fatal-parse failure).

import { readFileSync, readdirSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
import { Result, Schema } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlEdit from "../src/YamlEdit.js";
import * as YamlLint from "../src/YamlLint.js";

/** A rule flagging every scalar token `TODO` with a fix rewriting it to `content`. */
const rewriteTodo = (id: string, content: string): YamlLint.Rule => ({
	id,
	check: (ctx) =>
		ctx.tokens
			.filter((t) => t.kind === "scalar" && t.text === "TODO")
			.map(
				(t) =>
					new YamlLint.Diagnostic({
						rule: id,
						severity: "error",
						message: "TODO is not allowed",
						offset: t.offset,
						length: t.length,
						line: t.line,
						character: t.character,
						fix: YamlEdit.YamlEdit.make({ offset: t.offset, length: t.length, content }),
					}),
			),
});

/** Its fix rewrites `TODO` to `DONE`: a change of value, which `fix` withholds. */
const todoRule = rewriteTodo("no-todo", "DONE");

/** Its fix quotes `TODO`: a change of style, which `fix` applies. */
const quoteRule = rewriteTodo("quote-todo", '"TODO"');

describe("YamlLint.Config", () => {
	it("accepts bare severities, off, and opaque options for custom rules", () => {
		const config = YamlLint.Config.make({
			rules: { "line-length": "warning", "no-todo": { severity: "warning", anything: 1 }, custom: "off" },
		});
		assert.deepStrictEqual(config.rules.custom, "off");
	});

	it("rejects demoting or disabling parse-validity, loudly", () => {
		// Constructor validation fails loud (effect's `make` throws with a
		// generic message)…
		assert.throws(() => YamlLint.Config.make({ rules: { "parse-validity": "off" } }));
		assert.throws(() => YamlLint.Config.make({ rules: { "parse-validity": "warning" } }));
		assert.throws(() => YamlLint.Config.make({ rules: { "parse-validity": { severity: "error" } } }));
		// …and the schema decode path carries the typed error NAMING the entry.
		const messageOf = (input: unknown): string => {
			const r = Schema.decodeUnknownResult(YamlLint.Config)(input);
			assert.isTrue(Result.isFailure(r));
			return Result.isFailure(r) ? (r.failure as Error).message : "";
		};
		assert.include(messageOf({ rules: { "parse-validity": "off" } }), 'Rule "parse-validity" is always-on');
		assert.include(messageOf({ rules: { "parse-validity": "warning" } }), 'Rule "parse-validity" is always-on');
		assert.include(messageOf({ rules: { "parse-validity": {} } }), 'Rule "parse-validity" accepts no options');
	});

	it("allows an explicit redundant error severity on parse-validity", () => {
		const config = YamlLint.Config.make({ rules: { "parse-validity": "error" } });
		assert.strictEqual(config.rules["parse-validity"], "error");
	});

	it("rejects a typo'd option KEY on a built-in rule, naming the key and the rule", () => {
		// The reviewer's probe: `mxa` must not silently decode to {}.
		assert.throws(() => YamlLint.Config.make({ rules: { "line-length": { mxa: 100 } } }));
		const r = Schema.decodeUnknownResult(YamlLint.Config)({ rules: { "line-length": { mxa: 100 } } });
		assert.isTrue(Result.isFailure(r));
		if (Result.isFailure(r)) {
			assert.include(r.failure.message, "line-length");
			assert.include(r.failure.message, "mxa");
		}
		// Opaque options on a NON-catalog id keep working — custom rules
		// validate their own options.
		const custom = YamlLint.Config.make({ rules: { "my-rule": { anything: true, extra: 1 } } });
		assert.deepStrictEqual(custom.rules["my-rule"], { anything: true, extra: 1 });
	});

	it("rejects out-of-domain numeric options, naming the field", () => {
		for (const bad of [Number.NaN, -1, 1.5]) {
			const r = Schema.decodeUnknownResult(YamlLint.Config)({ rules: { "line-length": { max: bad } } });
			assert.isTrue(Result.isFailure(r), `max: ${bad} must be rejected`);
			if (Result.isFailure(r)) {
				assert.include(r.failure.message, "max");
				assert.include(r.failure.message, "non-negative integer");
			}
		}
		// Every numeric option across the catalog takes the same bound.
		for (const [rule, field] of [
			["empty-lines", "maxStart"],
			["comments-spacing", "minSpacesBefore"],
			["colon-spacing", "maxSpacesAfter"],
			["hyphen-spacing", "maxSpacesAfter"],
			["indentation", "spaces"],
		] as const) {
			const r = Schema.decodeUnknownResult(YamlLint.Config)({ rules: { [rule]: { [field]: -2 } } });
			assert.isTrue(Result.isFailure(r), `${rule}.${field}: -2 must be rejected`);
		}
		// `maxSpacesAfter: 0` would make the fix delete the separation space
		// and fuse the indicator with its content (`- item` → `-item`,
		// `a: val` → `a:val`) — the floor is 1, not 0.
		for (const rule of ["colon-spacing", "hyphen-spacing"] as const) {
			const r = Schema.decodeUnknownResult(YamlLint.Config)({ rules: { [rule]: { maxSpacesAfter: 0 } } });
			assert.isTrue(Result.isFailure(r), `${rule}.maxSpacesAfter: 0 must be rejected`);
			if (Result.isFailure(r)) {
				assert.include(r.failure.message, "greater than or equal to 1");
			}
		}
		// `maxSpacesBefore: 0` stays legal — `key:` needs no space before the colon.
		const before0 = Schema.decodeUnknownResult(YamlLint.Config)({
			rules: { "colon-spacing": { maxSpacesBefore: 0 } },
		});
		assert.isTrue(Result.isSuccess(before0), "colon-spacing.maxSpacesBefore: 0 must be accepted");
	});

	it("the presets are configs the schema accepts", () => {
		assert.instanceOf(YamlLint.defaultConfig, YamlLint.Config);
		assert.instanceOf(YamlLint.relaxedConfig, YamlLint.Config);
		// Composing a preset is object spread, not string resolution.
		const custom = YamlLint.Config.make({ rules: { ...YamlLint.defaultConfig.rules, "no-todo": "error" } });
		assert.strictEqual(custom.rules["no-todo"], "error");
	});
});

describe("YamlLint.lint", () => {
	it("skips rules that are off or absent from the config", () => {
		const text = "a: TODO\n";
		const off = YamlLint.lint(text, [todoRule], YamlLint.Config.make({ rules: { "no-todo": "off" } }));
		assert.strictEqual(off.length, 0);
		const absent = YamlLint.lint(text, [todoRule], YamlLint.Config.make({ rules: {} }));
		assert.strictEqual(absent.length, 0);
	});

	it("resolves severity: bare literal overrides what the rule emitted", () => {
		const found = YamlLint.lint("a: TODO\n", [todoRule], YamlLint.Config.make({ rules: { "no-todo": "warning" } }));
		assert.strictEqual(found[0]?.severity, "warning");
	});

	it("resolves severity from an options object, defaulting to error", () => {
		const explicit = YamlLint.lint(
			"a: TODO\n",
			[todoRule],
			YamlLint.Config.make({ rules: { "no-todo": { severity: "warning" } } }),
		);
		assert.strictEqual(explicit[0]?.severity, "warning");
		const defaulted = YamlLint.lint("a: TODO\n", [todoRule], YamlLint.Config.make({ rules: { "no-todo": {} } }));
		assert.strictEqual(defaulted[0]?.severity, "error");
	});

	it("hands the options object through to the rule", () => {
		let seen: unknown;
		const probe: YamlLint.Rule = {
			id: "probe",
			check: (_ctx, options) => {
				seen = options;
				return [];
			},
		};
		YamlLint.lint("a: 1\n", [probe], YamlLint.Config.make({ rules: { probe: { max: 3 } } }));
		assert.deepStrictEqual(seen, { max: 3 });
	});

	it("reports nothing on empty input under the default preset", () => {
		// Empty input has no lines — a phantom first line would make
		// empty-lines report "too many blank lines" on "".
		const found = YamlLint.lint("", YamlLint.builtins, YamlLint.defaultConfig);
		assert.deepStrictEqual(found, []);
	});

	it("sorts findings by position across rules", () => {
		const text = "a: TODO\nb: *missing\n";
		const found = YamlLint.lint(
			text,
			[...YamlLint.builtins, todoRule],
			YamlLint.Config.make({ rules: { "no-todo": "error" } }),
		);
		const offsets = found.map((d) => d.offset);
		assert.deepStrictEqual(
			offsets,
			[...offsets].sort((x, y) => x - y),
		);
		assert.isTrue(found.some((d) => d.rule === "no-todo"));
		assert.isTrue(found.some((d) => d.rule === "parse-validity"));
	});
});

describe("YamlLint.fixResult", () => {
	const config = YamlLint.Config.make({ rules: { "no-todo": "error" } });
	const quoteConfig = YamlLint.Config.make({ rules: { "quote-todo": "error" } });

	it("applies surgical fixes through YamlEdit.applyAll", () => {
		const result = YamlLint.fixResult("a: TODO\nb: TODO\n", [quoteRule], quoteConfig);
		assert.isTrue(Result.isSuccess(result));
		if (Result.isSuccess(result)) {
			assert.strictEqual(result.success, 'a: "TODO"\nb: "TODO"\n');
		}
	});

	it("preserves comments — the fix is surgical, never a reformat", () => {
		const result = YamlLint.fixResult("# header\na: TODO # trailing\n", [quoteRule], quoteConfig);
		assert.isTrue(Result.isSuccess(result));
		if (Result.isSuccess(result)) {
			assert.strictEqual(result.success, '# header\na: "TODO" # trailing\n');
		}
	});

	it("withholds a custom rule's fix that changes the value, and keeps reporting it", () => {
		const text = "a: TODO\nb: TODO\n";
		const result = YamlLint.fixResult(text, [todoRule], config);
		assert.deepStrictEqual(result, Result.succeed(text));
		assert.strictEqual(YamlLint.lint(text, [todoRule], config).length, 2);
	});

	it("drops the later of two overlapping fixes (earlier wins)", () => {
		// Two rules flag the same span: the first fix is applied, the second
		// dropped rather than throwing applyAll's overlap defect.
		const result = YamlLint.fixResult(
			"a: TODO\n",
			[quoteRule, rewriteTodo("rival", "'TODO'")],
			YamlLint.Config.make({ rules: { "quote-todo": "error", rival: "error" } }),
		);
		assert.deepStrictEqual(result, Result.succeed('a: "TODO"\n'));
	});

	it("drops the later of two zero-length fixes at the same offset (deterministic)", () => {
		const insertRule = (id: string, content: string): YamlLint.Rule => ({
			id,
			check: (ctx) => [
				new YamlLint.Diagnostic({
					rule: id,
					severity: "error",
					message: `insert ${content}`,
					offset: ctx.text.length,
					length: 0,
					line: 0,
					character: 0,
					fix: YamlEdit.YamlEdit.make({ offset: ctx.text.length, length: 0, content }),
				}),
			],
		});
		const result = YamlLint.fixResult(
			"a: 1\n",
			[insertRule("insert-a", "# A\n"), insertRule("insert-b", "# B\n")],
			YamlLint.Config.make({ rules: { "insert-a": "error", "insert-b": "error" } }),
		);
		assert.isTrue(Result.isSuccess(result));
		if (Result.isSuccess(result)) {
			// lint() orders equal positions by rule id, so insert-a wins and
			// insert-b is dropped — never both, never in arbitrary order.
			assert.strictEqual(result.success, "a: 1\n# A\n");
		}
	});

	it("fails with YamlParseError on fatally-invalid input", () => {
		const result = YamlLint.fixResult("a: *missing\n", [todoRule], config);
		assert.isTrue(Result.isFailure(result));
		if (Result.isFailure(result)) {
			assert.instanceOf(result.failure, Yaml.YamlParseError);
		}
	});
});

/**
 * Every import/export module specifier in `source`: comments stripped first
 * (a comment merely NAMING a module is not an import), then the `from "..."`
 * paths plus bare side-effect `import "..."` specifiers.
 */
const importSpecifiers = (source: string): ReadonlyArray<string> => {
	// Line comments first: a `/*` inside a `//` comment (a glob like
	// `src/internal/rules/*`) must not open a phantom block comment.
	const stripped = source.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");
	const out: Array<string> = [];
	for (const match of stripped.matchAll(/\bfrom\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm)) {
		const specifier = match[1] ?? match[2];
		if (specifier !== undefined) out.push(specifier);
	}
	return out;
};

describe("fix routes only through YamlEdit.applyAll — structural pin", () => {
	it("neither the lint module nor any rule imports YamlFormat", () => {
		const srcDir = new URL("../src/", import.meta.url);
		const files = [
			"YamlLint.ts",
			"internal/lintRule.ts",
			...readdirSync(new URL("internal/rules/", srcDir))
				.filter((f) => f.endsWith(".ts"))
				.map((f) => `internal/rules/${f}`),
		];
		for (const file of files) {
			const specifiers = importSpecifiers(readFileSync(new URL(file, srcDir), "utf8"));
			// Positive control: every checked module imports SOMETHING — a walker
			// that finds no imports would pass vacuously.
			assert.isAbove(specifiers.length, 0, `${file}: the import walker found no imports`);
			for (const specifier of specifiers) {
				assert.isFalse(
					/(?:^|\/)YamlFormat(?:\.js|\.ts)?$/.test(specifier),
					`${file} imports "${specifier}" — the lint layer must not reach for the formatter`,
				);
			}
		}
	});
});

describe("YamlLint.Context", () => {
	it("exists for malformed input: document carries the recovered diagnostics", () => {
		let ran = false;
		const probe: YamlLint.Rule = {
			id: "probe",
			check: (ctx) => {
				ran = true;
				assert.isAbove(ctx.document.errors.length, 0);
				assert.isAbove(ctx.tokens.length, 0);
				assert.isAbove(ctx.lines.length, 0);
				return [];
			},
		};
		YamlLint.lint("a: *missing\n", [probe], YamlLint.Config.make({ rules: { probe: "error" } }));
		assert.isTrue(ran, "probe rule must have been invoked");
	});

	it("lines carry text, offset and zero-based numbers", () => {
		let ran = false;
		const probe: YamlLint.Rule = {
			id: "probe",
			check: (ctx) => {
				ran = true;
				assert.deepStrictEqual(ctx.lines, [
					{ text: "a: 1", offset: 0, number: 0 },
					{ text: "b: 2", offset: 5, number: 1 },
				]);
				return [];
			},
		};
		YamlLint.lint("a: 1\nb: 2\n", [probe], YamlLint.Config.make({ rules: { probe: "error" } }));
		assert.isTrue(ran, "probe rule must have been invoked");
	});

	it("splits lines where the tokens do, a bare CR included", () => {
		// Rules index `ctx.lines` by a token's `line` (document-start,
		// document-end), so lines and tokens must share one line-break rule.
		// Under the old `\n`-only split, "a: 1\rb: 2\r" was one line while its
		// `b` token sat on line 1.
		let ran = false;
		const probe: YamlLint.Rule = {
			id: "probe",
			check: (ctx) => {
				ran = true;
				assert.deepStrictEqual(ctx.lines, [
					{ text: "a: 1", offset: 0, number: 0 },
					{ text: "b: 2", offset: 5, number: 1 },
				]);
				for (const token of ctx.tokens) {
					const line = ctx.lines[token.line];
					assert.isDefined(line, `token at ${token.offset} names line ${token.line}`);
					assert.strictEqual(token.offset - (line?.offset ?? 0), token.character);
				}
				return [];
			},
		};
		YamlLint.lint("a: 1\rb: 2\r", [probe], YamlLint.Config.make({ rules: { probe: "error" } }));
		assert.isTrue(ran, "probe rule must have been invoked");
	});

	it("lints a bare-CR document the way its LF twin lints", () => {
		// A trailing bare CR is a final line break: eof-newline stays quiet and
		// empty-lines sees no phantom blank line after it.
		const cr = YamlLint.lint("a: 1\rb: 2\r", YamlLint.builtins, YamlLint.defaultConfig);
		const lf = YamlLint.lint("a: 1\nb: 2\n", YamlLint.builtins, YamlLint.defaultConfig);
		assert.deepStrictEqual(cr, []);
		assert.deepStrictEqual(lf, []);
		const missing = YamlLint.lint("a: 1\rb: 2", YamlLint.builtins, YamlLint.defaultConfig);
		assert.deepStrictEqual(
			missing.map((d) => [d.rule, d.offset, d.line, d.character]),
			[["eof-newline", 9, 1, 4]],
		);
	});

	it("strips the CR of a CRLF and drops the empty segment after a trailing newline", () => {
		let ran = false;
		const probe: YamlLint.Rule = {
			id: "probe",
			check: (ctx) => {
				ran = true;
				assert.deepStrictEqual(ctx.lines, [
					{ text: "a: 1", offset: 0, number: 0 },
					{ text: "", offset: 6, number: 1 },
					{ text: "b: 2", offset: 8, number: 2 },
				]);
				return [];
			},
		};
		YamlLint.lint("a: 1\r\n\r\nb: 2\r\n", [probe], YamlLint.Config.make({ rules: { probe: "error" } }));
		assert.isTrue(ran, "probe rule must have been invoked");
	});
});

describe("a plain key of several lines between braces", () => {
	const rules = {
		truthy: "error",
		"trailing-spaces": "error",
		"empty-lines": "error",
		"colon-spacing": "error",
	} as const;
	const config = YamlLint.Config.make({ rules });

	it("is one text to the rules, as a quoted key and a plain value are", () => {
		for (const text of [
			"{yes\n  b: v}\n",
			"{a  \n  b: v}\n",
			"{a\n\n\n\n  b: v}\n",
			"{'a  \n  b': v}\n",
			"{k: a  \n  b}\n",
		]) {
			assert.deepStrictEqual(YamlLint.lint(text, YamlLint.builtins, config), [], JSON.stringify(text));
		}
	});

	it("has the spaces ahead of its colon removed", () => {
		const fixed = YamlLint.fixResult("{a\n  b : v}\n", YamlLint.builtins, config);
		assert.deepStrictEqual(fixed, Result.succeed("{a\n  b: v}\n"));
	});
});
