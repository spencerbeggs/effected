import { SourceMap } from "node:module";
import { assert, describe, it } from "@effect/vitest";
import type { OutputAsset, OutputBundle, OutputChunk } from "rolldown";
import { rolldown } from "rolldown";
import { escapeControlsPlugin } from "../../src/passes/escape-controls-plugin.js";

const c = (code: number): string => String.fromCodePoint(code);

/** What the plugin makes of a chunk whose final code is `code`, exactly as given, whatever rolldown would print. */
const escaped = async (code: string, fileName = "main.js", format = "esm"): Promise<string> => {
	const chunk = { type: "chunk", fileName, code, sourcemapFileName: null } as unknown as OutputChunk;
	const hook = escapeControlsPlugin().generateBundle as (
		options: unknown,
		bundle: OutputBundle,
	) => void | Promise<void>;
	await hook({ format }, { [fileName]: chunk });
	return chunk.code;
};

/** Every generated line of `code`, split as a source map counts them. */
const linesOf = (code: string): ReadonlyArray<string> => code.split(/\r\n|[\n\r\u2028\u2029]/);

/** Where `text` first starts in `code`, zero-based. */
const positionOf = (code: string, text: string): { readonly line: number; readonly column: number } => {
	const lines = linesOf(code);
	const line = lines.findIndex((candidate) => candidate.includes(text));
	assert.isAtLeast(line, 0, `${text} is in the code`);
	return { line, column: (lines[line] ?? "").indexOf(text) };
};

describe("escapeControlsPlugin", () => {
	it("escapes every C0 control but tab, LF and CR, and DEL, and leaves all other text alone", async () => {
		for (let unit = 0; unit < 0x100; unit++) {
			// Neither can stand raw in a string literal.
			if (unit === 0x0a || unit === 0x0d) continue;
			const control = (unit < 0x20 && unit !== 0x09) || unit === 0x7f;
			const char = unit === 0x22 || unit === 0x5c ? `\\${c(unit)}` : c(unit);
			const want = control ? `\\x${unit.toString(16).padStart(2, "0")}` : char;
			assert.strictEqual(await escaped(`f("é😀${char}1");`), `f("é😀${want}1");`, `U+${unit.toString(16)}`);
		}
	});

	it("replaces the backslash that escapes a control, and no other", async () => {
		for (const [open, close] of [
			['"', '"'],
			["`", "`"],
			["/", "/"],
		] as const) {
			const inside = async (text: string) => (await escaped(`f(${open}${text}${close});`)).slice(3, -3);
			assert.strictEqual(await inside(`a\\${c(1)}`), "a\\x01");
			assert.strictEqual(await inside(`a\\\\${c(1)}`), "a\\\\\\x01");
			assert.strictEqual(await inside(`a\\\\\\${c(1)}`), "a\\\\\\x01");
			assert.strictEqual(await inside(`a${c(1)}\\${c(2)}${c(0)}1`), "a\\x01\\x02\\x001");
		}
	});

	it("leaves a comment and a tagged template's text, and escapes the substitutions inside one", async () => {
		const code = `/* ${c(1)} */ f(tag\`${c(2)}\${"${c(3)}" + \`${c(4)}\`}${c(5)}\`);`;
		assert.strictEqual(await escaped(code), `/* ${c(1)} */ f(tag\`${c(2)}\${"\\x03" + \`\\x04\`}${c(5)}\`);`);
	});

	it("reads a declaration file, and leaves its comments", async () => {
		const declared = (one: string, two: string, three: string) =>
			`/** ${c(1)} */\nexport type T = "${one}" | \`a${two}\${string}\`;\nexport declare const x = "${three}[";`;
		for (const fileName of ["index.d.ts", "index.d.cts", "index.d.mts"]) {
			assert.strictEqual(
				await escaped(declared(c(1), c(0x7f), c(0x1b)), fileName),
				declared("\\x01", "\\x7f", "\\x1b"),
				fileName,
			);
		}
	});

	it("reads a CommonJS chunk as sloppy code", async () => {
		assert.strictEqual(
			await escaped(`x = 010; y = "${c(1)}"; return;`, "main.cjs", "cjs"),
			`x = 010; y = "\\x01"; return;`,
		);
	});

	it("leaves a chunk the parser refuses as it is", async () => {
		const code = `x = <b a="${c(1)}" />;`;
		assert.strictEqual(await escaped(code), code);
	});

	it("escapes a literal holding more controls than a call can take arguments", async () => {
		const count = 300_000;
		assert.strictEqual(await escaped(`f("${c(1).repeat(count)}");`), `f("${"\\x01".repeat(count)}");`);
	});

	it("tells a division from a regular expression", async () => {
		assert.strictEqual(
			await escaped(`x = a / 2; y = "${c(1)}"; z = b / /[/${c(2)}]/.lastIndex;`),
			`x = a / 2; y = "\\x01"; z = b / /[/\\x02]/.lastIndex;`,
		);
	});

	for (const minify of [true, false]) {
		it(`keeps the source map right, ${minify ? "minified" : "unminified"}`, async () => {
			// The line separator starts a new line inside the template, in the source and in the bundle, where the columns start over.
			const source = [
				"const US = String.fromCodePoint(31);",
				'export const a = (x) => [x, US, "probe-one", "\\x01\\x7f", "probe-two"];',
				`export const b = (x) => [x + "\\x02", \`\u2028\${x}\\x03\`, "probe-three", "\\x04", "probe-four"];`,
				'export const d = () => "probe-five";',
			].join("\n");
			const build = await rolldown({
				input: "main.js",
				plugins: [
					{
						name: "source",
						resolveId: (id) => (id === "main.js" ? id : null),
						load: (id) => (id === "main.js" ? source : null),
					},
					escapeControlsPlugin(),
				],
			});
			const { output } = await build.generate({ format: "esm", minify, sourcemap: true });
			await build.close();
			const { code } = output[0];
			assert.include(code, "\\x7f", "the literals before the probes grew");
			const map = output.find((file): file is OutputAsset => file.type === "asset");
			const resolved = new SourceMap(JSON.parse(String(map?.source)));
			for (const probe of ["probe-one", "probe-two", "probe-three", "probe-four", "probe-five"]) {
				// A literal is mapped at its opening quote.
				const generated = positionOf(code, probe);
				const original = positionOf(source, probe);
				const entry = resolved.findEntry(generated.line, generated.column - 1);
				assert.deepInclude(
					entry,
					{ generatedColumn: generated.column - 1, originalLine: original.line, originalColumn: original.column - 1 },
					probe,
				);
			}
		});
	}
});
