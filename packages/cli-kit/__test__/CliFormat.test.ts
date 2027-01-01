// CliFormat: a --format flag with the kit's default, and the one print that honours it.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Audience from "@effected/env/Audience";
import * as RuntimeEnv from "@effected/env/RuntimeEnv";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import { Console, Effect, Exit, Layer, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";
import type { CliFormatPrintOptions } from "../src/index.js";
import { CliFormat, CliLinks, CliTheme, Doc } from "../src/index.js";

const capturing = () => {
	const out: string[] = [];
	const err: string[] = [];
	const double: Console.Console = Object.assign(Object.create(console) as Console.Console, {
		log: (...args: ReadonlyArray<unknown>) => out.push(args.map(String).join(" ")),
		error: (...args: ReadonlyArray<unknown>) => err.push(args.map(String).join(" ")),
	});
	return { double, out, err };
};

const layers = (audience: Audience.Kind, actions = false) => {
	const terminal = TerminalEnv.layerTest({ stdinIsTerminal: false, stdout: { isTerminal: false, color: "none" } });
	return Layer.mergeAll(
		terminal,
		CliTheme.layer({ glyphs: "unicode" }).pipe(Layer.provide(terminal)),
		Audience.layerTest(audience),
		CliLinks.layerTest("off"),
		actions ? RuntimeEnv.layerTest({ ci: Option.some("github-actions") }) : Layer.empty,
	);
};

const output = {
	doc: () => [Doc.heading(1, "Doctor"), Doc.paragraph("all ", Doc.strong("good"))],
	json: () => ({ ok: true, note: "##[error] not a command" }),
};

const printed = (format: Parameters<typeof CliFormat.print>[0], audience: Audience.Kind = "human", actions = false) =>
	Effect.gen(function* () {
		const { double, out, err } = capturing();
		const exit = yield* CliFormat.print(format, output).pipe(
			Effect.provide(layers(audience, actions)),
			Effect.provideService(Console.Console, double),
			Effect.exit,
		);
		return { exit, out: out.join("\n"), err: err.join("\n") };
	});

describe("CliFormat.print", () => {
	it.effect("json writes the data, indented by two, on stdout", () =>
		Effect.gen(function* () {
			const { out, err } = yield* printed("json");
			assert.deepStrictEqual(JSON.parse(out), output.json());
			assert.include(out, '\n  "ok": true');
			assert.strictEqual(err, "");
		}),
	);

	it.effect("markdown and plain render the document; the data is never built", () =>
		Effect.gen(function* () {
			const markdown = yield* printed("markdown");
			assert.include(markdown.out, "# Doctor");
			assert.include(markdown.out, "**good**");
			const plain = yield* printed("plain");
			assert.include(plain.out, "Doctor");
			assert.notInclude(plain.out, "**good**");
		}),
	);

	it.effect("under GitHub Actions a ##[ in the JSON is escaped, and still decodes to the same data", () =>
		Effect.gen(function* () {
			const { out } = yield* printed("json", "ci", true);
			assert.notInclude(out, "##[");
			assert.deepStrictEqual(JSON.parse(out), output.json());
			const control = yield* printed("json", "ci", false);
			assert.include(control.out, "##[", "control: untouched outside Actions");
		}),
	);

	it.effect("json with no json output, or data JSON cannot hold, is a defect", () =>
		Effect.gen(function* () {
			const missing = yield* CliFormat.print("json", { doc: output.doc }).pipe(
				Effect.provide(layers("human")),
				Effect.exit,
			);
			assert.isTrue(Exit.hasDies(missing));
			const cycle: Record<string, unknown> = {};
			cycle.self = cycle;
			const bad = yield* CliFormat.print("json", { doc: output.doc, json: () => cycle }).pipe(
				Effect.provide(layers("human")),
				Effect.exit,
			);
			assert.isTrue(Exit.hasDies(bad));
		}),
	);

	it.effect("stderr writes there", () =>
		Effect.gen(function* () {
			const { double, out, err } = capturing();
			yield* CliFormat.print("json", output, { stream: "stderr", indent: 0 }).pipe(
				Effect.provide(layers("human")),
				Effect.provideService(Console.Console, double),
			);
			assert.deepStrictEqual(out, []);
			assert.deepStrictEqual(err, [JSON.stringify(output.json())]);
		}),
	);
});

describe("CliFormat.printJson", () => {
	const captured = (effect: Effect.Effect<void>, actions = false) =>
		Effect.gen(function* () {
			const { double, out, err } = capturing();
			const exit = yield* effect.pipe(
				actions ? Effect.provide(RuntimeEnv.layerTest({ ci: Option.some("github-actions") })) : (e) => e,
				Effect.provideService(Console.Console, double),
				Effect.exit,
			);
			return { exit, out, err };
		});

	it.effect("needs no presentation services, and writes what print writes for json, byte for byte", () =>
		Effect.gen(function* () {
			for (const actions of [false, true]) {
				const alone = yield* captured(CliFormat.printJson(output.json()), actions);
				const viaPrint = yield* printed("json", "ci", actions);
				assert.lengthOf(alone.out, 1, "one document, one write");
				assert.strictEqual(alone.out[0], viaPrint.out);
			}
		}),
	);

	it.effect("escapes ##[ under GitHub Actions only, and honours stream and indent", () =>
		Effect.gen(function* () {
			const actions = yield* captured(CliFormat.printJson(output.json()), true);
			assert.notInclude(actions.out[0] ?? "", "##[");
			assert.deepStrictEqual(JSON.parse(actions.out[0] ?? ""), output.json());
			const plain = yield* captured(CliFormat.printJson(output.json()));
			assert.include(plain.out[0] ?? "", "##[", "control: untouched outside Actions");
			const err = yield* captured(CliFormat.printJson([1, 2], { stream: "stderr", indent: 0 }));
			assert.deepStrictEqual(err.out, []);
			assert.deepStrictEqual(err.err, ["[1,2]"]);
		}),
	);

	it.effect("a value JSON cannot hold is a defect", () =>
		Effect.gen(function* () {
			const cycle: Record<string, unknown> = {};
			cycle.self = cycle;
			for (const value of [cycle, 1n, undefined]) {
				const { exit, out } = yield* captured(CliFormat.printJson(value));
				assert.isTrue(Exit.hasDies(exit));
				assert.deepStrictEqual(out, []);
			}
		}),
	);
});

describe('escape: "invisible"', () => {
	const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);
	/** What a value is written as, on one line; under GitHub Actions when `actions` is set. */
	const written = (value: unknown, options?: CliFormatPrintOptions, actions = false) =>
		Effect.gen(function* () {
			const { double, out } = capturing();
			yield* CliFormat.printJson(value, { indent: 0, ...options }).pipe(
				actions ? Effect.provide(RuntimeEnv.layerTest({ ci: Option.some("github-actions") })) : (e) => e,
				Effect.provideService(Console.Console, double),
			);
			return out.join("\n");
		});
	const ESCAPE = { escape: "invisible" } as const;
	const units = (text: string): string =>
		text
			.split("")
			.map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
			.join("");

	// Every class the option names, and each class of the kit's table a JSON string can hold raw.
	const HIDDEN: Readonly<Record<string, ReadonlyArray<number>>> = {
		"bidi controls": [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069],
		"zero-width characters and joiners": [0x200b, 0x200c, 0x200d, 0x2060, 0xfeff, 0x00ad],
		"TAG characters": [0xe0000, 0xe0001, 0xe0041, 0xe007f],
		"line and paragraph separators": [0x2028, 0x2029],
		"variation selectors": [0xfe00, 0xfe0e, 0xfe0f, 0xe0100],
		"blank fillers": [0x2800, 0x3164, 0x115f, 0x1160, 0xffa0],
		"DEL and the C1 controls": [0x7f, 0x80, 0x85, 0x9b, 0x9f],
	};

	for (const [name, codePoints] of Object.entries(HIDDEN)) {
		it.effect(`writes ${name} as escapes, in a value and in a key`, () =>
			Effect.gen(function* () {
				for (const codePoint of codePoints) {
					const char = c(codePoint);
					const value = { [`k${char}`]: `a${char}b` };
					const text = yield* written(value, ESCAPE);
					assert.strictEqual(text, `{"k${units(char)}":"a${units(char)}b"}`);
					assert.deepStrictEqual(JSON.parse(text), value);
					assert.include(yield* written(value), char, "control: written raw by default");
				}
			}),
		);
	}

	it.effect("escapes a joiner and a selector doing their work too, and an astral character as its surrogate pair", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* written(c(0xe0041), ESCAPE), '"\\udb40\\udc41"');
			const family = c(0x1f468, 0x200d, 0x1f469);
			assert.strictEqual(yield* written(family, ESCAPE), `"${c(0x1f468)}\\u200d${c(0x1f469)}"`);
		}),
	);

	it.effect("leaves visible text and the layout alone", () =>
		Effect.gen(function* () {
			const value = {
				"h\u00e9llo": ["\u65e5\u672c", c(0x1f600), "\u05d0\u05d1", 'quote " and \\ slash', "tab\t"],
				n: [1, null],
			};
			for (const indent of [0, 2]) {
				const text = yield* written(value, { ...ESCAPE, indent });
				assert.strictEqual(text, JSON.stringify(value, null, indent));
			}
		}),
	);

	it.effect("default output is JSON.stringify's, byte for byte", () =>
		Effect.gen(function* () {
			const value = { [c(0x202e)]: c(0x200b, 0xe0041, 0x2028, 0xfeff, 0x9b) };
			assert.strictEqual(yield* written(value), JSON.stringify(value));
			assert.strictEqual(yield* written(value, { escape: undefined }), JSON.stringify(value));
		}),
	);

	it.effect("a backslash before a hidden character stays an escaped backslash", () =>
		Effect.gen(function* () {
			const value = `\\${c(0x202e)}`;
			const text = yield* written(value, ESCAPE);
			assert.strictEqual(text, '"\\\\\\u202e"');
			assert.strictEqual(JSON.parse(text), value);
		}),
	);

	it.effect("combines with the ##[ escape under GitHub Actions", () =>
		Effect.gen(function* () {
			const value = { note: `##[error]${c(0x202e)}`, split: `##${c(0x200b)}[error]` };
			const text = yield* written(value, ESCAPE, true);
			assert.strictEqual(text, '{"note":"#\\u0023[error]\\u202e","split":"##\\u200b[error]"}');
			assert.deepStrictEqual(JSON.parse(text), value);
		}),
	);

	it.effect("CliFormat.print's json takes it and writes what printJson writes", () =>
		Effect.gen(function* () {
			const value = { [`k${c(0x202e)}`]: c(0xfeff) };
			const { double, out } = capturing();
			yield* CliFormat.print("json", { doc: output.doc, json: () => value }, { ...ESCAPE, indent: 0 }).pipe(
				Effect.provide(layers("human")),
				Effect.provideService(Console.Console, double),
			);
			assert.deepStrictEqual(out, [yield* written(value, ESCAPE)]);
			assert.deepStrictEqual(out, ['{"k\\u202e":"\\ufeff"}']);
		}),
	);

	// Dense in hidden characters: an arbitrary string almost never holds one.
	const Text = Schema.Array(
		Schema.Union([
			Schema.Literals([
				...Object.values(HIDDEN)
					.flat()
					.map((codePoint) => c(codePoint)),
				c(0xd83d),
				"\\",
				'"',
				"##[",
			]),
			Schema.String,
		]),
	);
	const hidden = new RegExp(
		`[${Object.values(HIDDEN)
			.flat()
			.map((codePoint) => c(codePoint))
			.join("")}]`,
		"u",
	);

	it.effect.prop(
		"any JSON value reads back identical, with no hidden character left in the output",
		{ entries: Schema.Array(Schema.Struct({ key: Text, value: Text })), actions: Schema.Boolean },
		({ entries, actions }) =>
			Effect.gen(function* () {
				const value = entries.map((entry) => ({ [entry.key.join("")]: entry.value.join("") }));
				const text = yield* written(value, ESCAPE, actions);
				assert.deepStrictEqual(JSON.parse(text), JSON.parse(JSON.stringify(value)));
				assert.deepStrictEqual(JSON.parse(text), value);
				assert.notMatch(text, hidden);
			}),
		{ arbitrary: { runs: 200 } },
	);
});

describe("CliFormat.flag", () => {
	const parsed = (flag: Flag.Flag<string>, argv: ReadonlyArray<string>) =>
		Effect.gen(function* () {
			let seen: string | undefined;
			const command = Command.make("tool", { format: flag }, ({ format }) =>
				Effect.sync(() => {
					seen = format;
				}),
			);
			const { double, out, err } = capturing();
			const exit = yield* Command.runWith(command, { version: "1.0.0" })(argv).pipe(
				Effect.provide(NodeServices.layer),
				Effect.provideService(Console.Console, double),
				Effect.exit,
			);
			return { seen, exit, out: out.join("\n"), err: err.join("\n") };
		});

	it.effect("defaults to auto when offered, otherwise the first, and an explicit default wins", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* parsed(CliFormat.flag(["json", "auto"]), [])).seen, "auto");
			assert.strictEqual((yield* parsed(CliFormat.flag(["markdown", "json"]), [])).seen, "markdown");
			assert.strictEqual((yield* parsed(CliFormat.flag(["markdown", "json"], { default: "json" }), [])).seen, "json");
		}),
	);

	it.effect("accepts an offered format and refuses any other as a usage error", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* parsed(CliFormat.flag(["auto", "json"]), ["--format", "json"])).seen, "json");
			const refused = yield* parsed(CliFormat.flag(["auto", "json"]), ["--format", "yaml"]);
			assert.isUndefined(refused.seen);
			assert.isTrue(Exit.isFailure(refused.exit));
		}),
	);

	it.effect("takes another name", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				(yield* parsed(CliFormat.flag(["auto", "json"], { name: "output" }), ["--output", "json"])).seen,
				"json",
			);
		}),
	);

	it.effect("an alias offers the caller's name for a built-in format, and yields the built-in", () =>
		Effect.gen(function* () {
			const flag = CliFormat.flag(["json"], { aliases: { human: "auto" }, default: "human" });
			assert.strictEqual((yield* parsed(flag, [])).seen, "auto");
			assert.strictEqual((yield* parsed(flag, ["--format", "human"])).seen, "auto");
			assert.strictEqual((yield* parsed(flag, ["--format", "json"])).seen, "json");
			const refused = yield* parsed(flag, ["--format", "auto"]);
			assert.isUndefined(refused.seen, "the target is not offered under its own name unless listed");
			assert.isTrue(Exit.isFailure(refused.exit));
		}),
	);

	it.effect("an alias default never widens the value's type to the alias: it stays the canonical format", () =>
		Effect.gen(function* () {
			// #1464: `default: "text"` was an inference site for the custom-format parameter, so the flag was typed
			// `Flag<"json" | "auto" | "text">` and callers normalised a value that could never be "text".
			const canonical: Flag.Flag<"json" | "auto"> = CliFormat.flag(["json"], {
				aliases: { text: "auto" },
				default: "text",
			});
			// @ts-expect-error an alias is not one of the values
			const widened: Flag.Flag<"text"> = canonical;
			assert.isDefined(widened);
			assert.strictEqual((yield* parsed(canonical, [])).seen, "auto");
			assert.strictEqual((yield* parsed(canonical, ["--format", "text"])).seen, "auto");
			assert.strictEqual((yield* parsed(canonical, ["--format=text"])).seen, "auto");
		}),
	);

	it.effect("a custom format is offered and yielded as itself", () =>
		Effect.gen(function* () {
			const flag = CliFormat.flag(["json"], { custom: ["mermaid", "dot"], default: "mermaid" });
			assert.strictEqual((yield* parsed(flag, [])).seen, "mermaid");
			assert.strictEqual((yield* parsed(flag, ["--format", "dot"])).seen, "dot");
			assert.strictEqual((yield* parsed(flag, ["--format", "json"])).seen, "json");
			const help = yield* parsed(flag, ["--help"]);
			assert.include(help.out, "json, mermaid, dot (default mermaid)");
		}),
	);

	it.effect("is one plain flag: --json is unknown, and core's combinators such as an alias apply to it", () =>
		Effect.gen(function* () {
			const refused = yield* parsed(CliFormat.flag(["auto", "json"]), ["--json"]);
			assert.isUndefined(refused.seen);
			assert.isTrue(Exit.isFailure(refused.exit));
			const aliased = CliFormat.flag(["auto", "json"]).pipe(Flag.withAlias("f"));
			const short = yield* parsed(aliased, ["-f", "json"]);
			assert.isTrue(Exit.isSuccess(short.exit));
			assert.strictEqual(short.seen, "json");
			assert.strictEqual((yield* parsed(aliased, [])).seen, "auto");
		}),
	);

	it("clashing names and an unoffered default are programming mistakes", () => {
		assert.throws(() => CliFormat.flag(["json"], { aliases: { auto: "json" } as never }), /built-in format/);
		assert.throws(() => CliFormat.flag(["json"], { custom: ["plain"] as never }), /built-in format/);
		assert.throws(() => CliFormat.flag(["json"], { aliases: { human: "auto" }, custom: ["human"] }), /offered twice/);
		assert.throws(() => CliFormat.flag(["json", "json"]), /offered twice/);
		assert.throws(() => CliFormat.flag(["json"], { default: "auto" as never }), /not one of/);
		// control: the same options, untangled, construct
		CliFormat.flag(["json"], { aliases: { human: "auto" }, custom: ["dot"], default: "human" });
	});
});
