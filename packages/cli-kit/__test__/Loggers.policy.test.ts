import { assert, describe, it } from "@effect/vitest";
import * as Audience from "@effected/env/Audience";
import * as RuntimeEnv from "@effected/env/RuntimeEnv";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import { Cause, Console, Effect, Layer, Option } from "effect";
import type { CliLogOptions } from "../src/index.js";
import { CliLog, CliLogger } from "../src/index.js";
import { commandLines, isCommand } from "./helpers/runnerCommands.js";

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(7);
const MARK = String.fromCodePoint(0x2800);

const capturing = () => {
	const out: string[] = [];
	const err: string[] = [];
	const double: Console.Console = Object.assign(Object.create(console) as Console.Console, {
		log: (...args: ReadonlyArray<unknown>) => out.push(args.map(String).join(" ")),
		error: (...args: ReadonlyArray<unknown>) => err.push(args.map(String).join(" ")),
	});
	return { double, out, err };
};

type Ci = "github-actions" | "generic" | "absent";

const runtime = (ci: Ci) => (ci === "absent" ? Layer.empty : RuntimeEnv.layerTest({ ci: Option.some(ci) }));

/** Run `program` under the plain CliLogger and a captured Console, with an optional CurrentRuntimeEnv. */
const plain = (program: Effect.Effect<void>, ci: Ci = "absent", options: Parameters<typeof CliLogger.layer>[0] = {}) =>
	Effect.gen(function* () {
		const { double, err } = capturing();
		yield* program.pipe(
			Effect.provide(runtime(ci)),
			Effect.provide(CliLogger.layer(options)),
			Effect.provideService(Console.Console, double),
		);
		return err;
	});

/** The same under CliLog with a fixed format, level Debug, and the audience and terminal given; the sink alone by default. */
const diagnostics = (
	program: Effect.Effect<void>,
	format: "json" | "pretty",
	ci: Ci,
	audience: "human" | "agent" = "human",
	options: Pick<CliLogOptions, "logger" | "plainLogger"> = { plainLogger: false },
) =>
	Effect.gen(function* () {
		const { double, err } = capturing();
		const terminal = TerminalEnv.layerTest({ stderr: { isTerminal: true, color: "truecolor" } });
		yield* program.pipe(
			Effect.provide(runtime(ci)),
			Effect.provide(
				CliLog.layer({ format, level: "Debug", ...options }).pipe(
					Layer.provide(Layer.mergeAll(terminal, Audience.layerTest(audience))),
				) as Layer.Layer<never>,
			),
			Effect.provideService(Console.Console, double),
		);
		return err;
	});

const HOSTILE = `x\r::error::injected\nprefix ##[add-mask]secret ${ESC}[31mred${ESC}[0m ${ESC}]8;;http://evil${BEL}y`;

describe("CliLogger sanitises and, under GitHub Actions, neutralizes", () => {
	it.effect("an agent or human gets no escape, BEL or carriage return from Effect.logError", () =>
		Effect.gen(function* () {
			const err = yield* plain(Effect.logError(`${ESC}[31mx${ESC}[0m`));
			assert.deepStrictEqual(err, ["x"]);
			const text = (yield* plain(Effect.logError(HOSTILE))).join("\n");
			assert.notInclude(text, ESC);
			assert.notInclude(text, BEL);
			assert.notInclude(text, "evil");
			assert.include(text, "injected", "the text itself is kept");
		}),
	);

	it.effect("under GitHub Actions no line is a command to either runner parser", () =>
		Effect.gen(function* () {
			for (const text of [
				HOSTILE,
				"x\n::error::y",
				"prefix ##[error]y",
				"a\r::add-mask::z",
				"b\r\n  ##[stop-commands]t",
			]) {
				const err = yield* plain(Effect.logError(text), "github-actions");
				assert.deepStrictEqual(commandLines(err.join("\n")), [], JSON.stringify(text));
				assert.isAbove(err.length, 0);
			}
		}),
	);

	it.effect("outside GitHub Actions the text is left alone: no marker, the command lines are still there", () =>
		Effect.gen(function* () {
			for (const ci of ["absent", "generic"] as const) {
				const err = yield* plain(Effect.logError("x\n::error::y ##[z]"), ci);
				assert.notInclude(err.join("\n"), MARK, ci);
				assert.strictEqual(commandLines(err.join("\n")).length, 1, ci);
			}
		}),
	);

	it.effect("an ordinary line and a bare ## are untouched, even under Actions", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* plain(Effect.log("synced 3 repos", "## Heading"), "github-actions"), [
				"synced 3 repos ## Heading",
			]);
		}),
	);

	it.effect("a custom render receives sanitised string input and owns its own output", () =>
		Effect.gen(function* () {
			const painted = (m: unknown) => `${ESC}[1m${String(Array.isArray(m) ? m.join(" ") : m)}${ESC}[22m`;
			const err = yield* plain(Effect.logError(`${ESC}[31mhostile${ESC}[0m`), "absent", { render: painted });
			assert.deepStrictEqual(err, [`${ESC}[1mhostile${ESC}[22m`]);
		}),
	);

	it.effect("a custom render's lines are still neutralized under Actions", () =>
		Effect.gen(function* () {
			const err = yield* plain(Effect.logError("fine"), "github-actions", { render: () => "::add-mask::from-render" });
			assert.deepStrictEqual(commandLines(err.join("\n")), []);
		}),
	);
});

describe("CliLog's pretty line sanitises and neutralizes", () => {
	it.effect("the message, and an error cause, carry no escape, whatever the audience", () =>
		Effect.gen(function* () {
			for (const audience of ["human", "agent"] as const) {
				const err = yield* diagnostics(
					Effect.logError(HOSTILE, new Error(`cause ${ESC}[2Jboom`)),
					"pretty",
					"absent",
					audience,
				);
				const text = err.join("\n");
				// The kit paints the level itself with a human on a colour terminal; nothing the message carried survives.
				assert.notInclude(text, `${ESC}[31mred`);
				assert.notInclude(text, `${ESC}]8`);
				assert.notInclude(text, `${ESC}[2J`);
				assert.notInclude(text, BEL);
				assert.notInclude(text, "evil");
				assert.include(text, "injected");
			}
		}),
	);

	it.effect("under GitHub Actions no pretty line is a command", () =>
		Effect.gen(function* () {
			for (const text of [HOSTILE, "x\n::error::y", "prefix ##[error]y", "a\r\n::add-mask::z"]) {
				const err = yield* diagnostics(Effect.logError(text), "pretty", "github-actions");
				assert.deepStrictEqual(commandLines(err.join("\n")), [], JSON.stringify(text));
				assert.isAbove(err.length, 0);
			}
		}),
	);

	it.effect("outside Actions the pretty text is untouched by neutralizing", () =>
		Effect.gen(function* () {
			const err = yield* diagnostics(Effect.logError("x\n::error::y"), "pretty", "generic");
			assert.notInclude(err.join("\n"), MARK);
			assert.isAbove(commandLines(err.join("\n")).length, 0);
		}),
	);
});

describe("CliLog's NDJSON: a runner can read ##[ out of a JSON string too", () => {
	const parsed = (line: string) => JSON.parse(line) as { message: unknown };

	it.effect("under Actions no NDJSON line is a command, and the message decodes back to exactly what was logged", () =>
		Effect.gen(function* () {
			for (const text of ["prefix ##[add-mask]secret", "x\n::error::y ##[stop-commands]t", "a ##[b] c ##[d]"]) {
				const err = yield* diagnostics(Effect.logError(text), "json", "github-actions");
				const lines = err.filter((line) => line.startsWith("{"));
				assert.strictEqual(lines.length, 1, JSON.stringify(err));
				assert.isFalse(isCommand(lines[0] ?? ""), `the legacy parser finds ##[ anywhere: ${lines[0]}`);
				assert.strictEqual(parsed(lines[0] ?? "").message, text, "lossless: the JSON decodes to the same text");
			}
		}),
	);

	it.effect("outside Actions the NDJSON line is exactly what JSON.stringify gives", () =>
		Effect.gen(function* () {
			const err = yield* diagnostics(Effect.logError("prefix ##[add-mask]secret"), "json", "absent");
			const line = err.find((entry) => entry.startsWith("{")) ?? "";
			assert.include(line, "##[add-mask]");
			assert.strictEqual(parsed(line).message, "prefix ##[add-mask]secret");
		}),
	);

	it.effect("a control character in a message is already escaped by JSON, so the line has none", () =>
		Effect.gen(function* () {
			const err = yield* diagnostics(Effect.logError(`a${ESC}[31mb\r\n`), "json", "github-actions");
			const line = err.find((entry) => entry.startsWith("{")) ?? "";
			assert.notInclude(line, ESC);
			assert.notInclude(line, "\r");
		}),
	);
});

describe("a cause's text is a program's own text too (#1838)", () => {
	const hostile = Cause.fail(new Error(HOSTILE));

	it.effect("CliLogger removes the escapes and control characters a cause carries", () =>
		Effect.gen(function* () {
			// The escape split over the message and the cause must not come together again either.
			const text = (yield* plain(Effect.logError(`failed${ESC}`, hostile))).join("\n");
			for (const byte of [ESC, BEL, "\r"]) assert.notInclude(text, byte, JSON.stringify(byte));
			assert.notInclude(text, "evil");
			assert.include(text, "failed: x");
			assert.include(text, "injected", "the text itself is kept");
		}),
	);

	it.effect("a custom render's own escapes stay, and the cause after them is still sanitised", () =>
		Effect.gen(function* () {
			const err = yield* plain(Effect.logError("m", Cause.fail(new Error(`${ESC}[31mred${ESC}[0m`))), "absent", {
				render: (message) => `${ESC}[1m${String(message)}${ESC}[22m`,
			});
			assert.deepStrictEqual(err, [`${ESC}[1mm${ESC}[22m: red`]);
		}),
	);

	it.effect("under GitHub Actions a cause cannot write a command, after a message or on a line of its own", () =>
		Effect.gen(function* () {
			for (const text of [HOSTILE, "x\n::error::y", "::error::y", "##[add-mask]z"]) {
				const cause = Cause.fail(new Error(text));
				for (const program of [Effect.logError("failed", cause), Effect.logError(cause)]) {
					const err = yield* plain(program, "github-actions");
					assert.isAbove(err.length, 0);
					assert.deepStrictEqual(commandLines(err.join("\n")), [], JSON.stringify(text));
				}
			}
			// The control: outside Actions the same line is one a runner would read as a command.
			assert.isAbove(
				commandLines((yield* plain(Effect.logError(Cause.fail(new Error("::error::y"))))).join("\n")).length,
				0,
			);
		}),
	);

	it.effect("CliLog's plain line carries the reason beside the sink's line, in either format", () =>
		Effect.gen(function* () {
			const program = Effect.logError("could not save", Cause.fail(new Error("disk full")));
			const [plainJson, json, ...moreJson] = yield* diagnostics(program, "json", "absent", "agent", {});
			assert.strictEqual(plainJson, "could not save: disk full");
			assert.deepStrictEqual(moreJson, []);
			const record = JSON.parse(json ?? "") as { readonly message: unknown; readonly cause: string };
			assert.strictEqual(record.message, "could not save", "NDJSON keeps the message and the cause apart");
			assert.include(record.cause, "disk full");

			const [plainPretty, pretty, ...morePretty] = yield* diagnostics(program, "pretty", "absent", "agent", {});
			assert.strictEqual(plainPretty, "could not save: disk full");
			assert.deepStrictEqual(morePretty, []);
			assert.include(
				pretty ?? "",
				" could not save\nError: disk full",
				"the pretty record keeps the cause below, whole",
			);
		}),
	);

	it.effect("cause: false reaches the CliLogger that CliLog builds, and leaves the sink's record whole", () =>
		Effect.gen(function* () {
			const [first, second] = yield* diagnostics(
				Effect.logError("could not save", Cause.fail(new Error("disk full"))),
				"json",
				"absent",
				"agent",
				{ logger: { cause: false } },
			);
			assert.strictEqual(first, "could not save");
			assert.include(second ?? "", "disk full");
		}),
	);
});
