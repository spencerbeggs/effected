// @module-tag e2e
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { ActionBuilder } from "../../src/index.js";
import { configOf, withFiles } from "./action-fixture.js";

const c = (code: number): string => String.fromCodePoint(code);

const ACTION_YML = `name: test
description: A test action
runs:
  using: node24
  main: dist/main.js
branding:
  icon: zap
  color: blue
`;

/** Every raw control byte in `file` but tab, LF and CR, as the check defines them. */
const rawControls = (file: string): ReadonlyArray<number> =>
	[...readFileSync(file)].filter((byte) => (byte < 0x20 && ![0x09, 0x0a, 0x0d].includes(byte)) || byte === 0x7f);

/** What `run(input)` of the module at `file` answers in a fresh Node, so nothing but Node reads the module. */
const run = (file: string, input: string): unknown => {
	const program = `const { run } = await import(${JSON.stringify(pathToFileURL(file).href)});
process.stdout.write(JSON.stringify(run(${JSON.stringify(input)})));`;
	return JSON.parse(
		execFileSync(process.execPath, ["--input-type=module", "-e", program], {
			encoding: "utf8",
			env: { PATH: process.env.PATH ?? "" },
		}),
	);
};

const INPUT = `a${c(0x1e)}b${c(0x1f)}c${c(0x7f)}d${c(1)}e${c(0)}f`;

/** A module that builds controls in every way rolldown prints as a raw byte, and a few it might come to. */
const CONTROLS = `
const RS = String.fromCodePoint(30);
const US = String.fromCodePoint(31);
const DEL = String.fromCodePoint(127);
const NUL = String.fromCodePoint(0);
const ESC = String.fromCodePoint(27);
const SOH = String.fromCharCode(1);
const COMPUTED = String.fromCodePoint(Number("30"));
const SPREAD = String.fromCodePoint(...[31]);
const every = "${Array.from({ length: 32 }, (_, code) => `\\x${code.toString(16).padStart(2, "0")}`).join("")}\\x7f";
export const run = (input) => ({
	records: input.split(RS).map((record) => record.split(US)),
	computed: input.split(COMPUTED),
	spread: input.split(SPREAD),
	built: \`\${input}\${DEL}\${NUL}1\${ESC}[0m\${SOH}\`,
	every,
	everyIn: \`\${input}\${every}é😀\`,
	string: ["a\\x01b\\x7fc", "\\\\\\x01", "\\\\\\\\\\x02", "\\x001", "\\u001e\\0"],
	template: \`a\\x02\${input}\\x1f\\\\\\x03\`,
	rawTemplate: \`a${c(2)}\${input}\\${c(3)}\`,
	regex: input.replace(/[\\x01-\\x1f]/g, "-"),
	rawRegex: input.replace(/[${c(1)}-${c(0x1f)}]|\\${c(0x7f)}/g, "+"),
	builtRegex: input.replace(new RegExp("\\x1e|\\x7f", "g"), "*"),
	key: { "\\x01key": input.length },
});
`;

const buildAction = (cwd: string, minify: boolean) =>
	ActionBuilder.build({
		cwd,
		root: cwd,
		config: configOf({ entries: { main: "src/main.mjs" }, build: { minify }, validation: { strict: true } }),
		validate: true,
		persist: false,
		ci: true,
		check: false,
	});

for (const minify of [true, false]) {
	describe(`control characters in ${minify ? "a minified" : "an unminified"} action bundle`, () => {
		it.live("are written as escapes that keep every value", () =>
			withFiles({ "action.yml": ACTION_YML, "src/main.mjs": CONTROLS }, (cwd) =>
				Effect.gen(function* () {
					const result = yield* buildAction(cwd, minify);
					const bundle = join(cwd, "dist", "main.js");
					assert.deepStrictEqual(result.validation.warnings, []);
					assert.deepStrictEqual(rawControls(bundle), []);
					assert.deepStrictEqual(run(bundle, INPUT), run(join(cwd, "src", "main.mjs"), INPUT));
					assert.strictEqual(result.build.entries[0]?.importCheck, "passed");
					assert.strictEqual(result.build.entries[0]?.stats?.size, readFileSync(bundle).byteLength);
				}),
			),
		);

		it.live("stay raw, and are reported, in a tagged template's text and a legal comment", () =>
			withFiles(
				{
					"action.yml": ACTION_YML,
					"src/main.mjs": `/*! license ${c(0x1e)} text */
export const run = (input) => ({ raw: String.raw\`a${c(1)}\${input + "\\x02"}\\${c(0x7f)}\` });
`,
				},
				(cwd) =>
					Effect.gen(function* () {
						const error = yield* buildAction(cwd, minify).pipe(Effect.flip);
						assert.strictEqual(error._tag, "ValidationFailed");
						if (error._tag !== "ValidationFailed") return;
						assert.deepStrictEqual(
							error.validation.warnings.map((warning) => warning.code),
							["BUNDLE_CONTROL_BYTES"],
						);
						assert.include(error.validation.warnings[0]?.message ?? "", "holds 3 raw control bytes");
						const bundle = join(cwd, "dist", "main.js");
						assert.sameMembers([...rawControls(bundle)], [0x1e, 0x01, 0x7f]);
						assert.deepStrictEqual(run(bundle, "x"), { raw: `a${c(1)}x${c(2)}\\${c(0x7f)}` });
					}),
			),
		);
	});
}
