import { assert, describe, it } from "@effect/vitest";
import * as WorkflowCommand from "@effected/github-commands/WorkflowCommand";
import { Cause, Effect, Layer, References } from "effect";
import { TestConsole } from "effect/testing";
import { ActionEnvironment, ActionLogger } from "../src/index.js";
import { commandLines } from "./helpers/runnerCommands.js";

/**
 * An entry's cause is written after its message, as `message: reason`: the kit puts a failure in the cause slot of a log
 * call, so a logger that drops the cause drops why.
 */

const MARK = String.fromCodePoint(0x2800);

/** Everything written to `Console.log`, as strings, in order. */
const lines = Effect.map(TestConsole.logLines, (captured) => captured.map(String));

/** What `program` logs through the workflow-command logger, at every level. */
const logged = <A, E>(program: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		yield* program;
		return yield* lines;
	}).pipe(Effect.provide(ActionLogger.layerLogger), Effect.provideService(References.MinimumLogLevel, "All"));

const live = <A, E>(program: Effect.Effect<A, E, ActionLogger>) =>
	program.pipe(
		Effect.provide([ActionLogger.layer.pipe(Layer.provide(ActionEnvironment.layerTest({}))), ActionLogger.layerLogger]),
	);

const LEVELS = [
	{ name: "error", log: Effect.logError, prefix: "::error::" },
	{ name: "warning", log: Effect.logWarning, prefix: "::warning::" },
	{ name: "info", log: Effect.logInfo, prefix: "" },
	{ name: "debug", log: Effect.logDebug, prefix: "::debug::" },
] as const;

const CAUSES = [
	{ name: "a failure", cause: Cause.fail(new Error("disk full")), line: "could not save: disk full" },
	{
		name: "a failure with a cause chain",
		cause: Cause.fail(new Error("disk full", { cause: new Error("ENOSPC") })),
		line: "could not save: disk full: ENOSPC",
	},
	{
		name: "a defect",
		cause: Cause.die(new TypeError("x is not a function")),
		line: "could not save: x is not a function",
	},
	{
		name: "a composite cause",
		cause: Cause.combine(Cause.fail(new Error("first")), Cause.die("second")),
		line: "could not save: first; second",
	},
	{ name: "an interrupt-only cause", cause: Cause.interrupt(1), line: "could not save" },
	{ name: "an empty cause", cause: Cause.empty, line: "could not save" },
	{ name: "a failure with no text", cause: Cause.fail(new Error("")), line: "could not save" },
] as const;

describe("ActionLogger writes an entry's cause after its message", () => {
	for (const { name: level, log, prefix } of LEVELS) {
		for (const { name, cause, line } of CAUSES) {
			it.effect(`${level}: ${name}`, () =>
				Effect.gen(function* () {
					assert.deepStrictEqual(yield* logged(log("could not save", cause)), [`${prefix}${line}`]);
				}),
			);
		}

		it.effect(`${level}: a cause logged with no message is its reason alone`, () =>
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* logged(log(Cause.fail(new Error("disk full")))), [`${prefix}disk full`]);
			}),
		);
	}

	it.effect("the source annotation still renders, and the reason is data after it", () =>
		live(
			Effect.gen(function* () {
				const logger = yield* ActionLogger;
				yield* logger.annotated(
					{ file: "src/a.ts", startLine: 3 },
					Effect.logWarning("careful", Cause.fail(new Error("why"))),
				);
				assert.deepStrictEqual(yield* lines, ["::warning file=src/a.ts,line=3::careful: why"]);
			}),
		),
	);

	it.effect("a value with no text form is still logged", () =>
		Effect.gen(function* () {
			const hostile = Object.assign(Object.create(null) as object, { self: null as unknown });
			hostile.self = hostile;
			assert.deepStrictEqual(yield* logged(Effect.logWarning("odd", Cause.fail(hostile))), [
				"::warning::odd: [unprintable value]",
			]);
		}),
	);
});

const HOSTILE = [
	"ok\n::add-mask::x",
	"::add-mask::leading",
	"prefix ##[error]y",
	"a\r::error::cr",
	"b%0A::error::encoded",
	"c\r\n  ##[stop-commands]tok",
];

describe("a cause's text is never a workflow command", () => {
	for (const text of HOSTILE) {
		it.effect(`${JSON.stringify(text)}, at every level, with and without a message`, () =>
			Effect.gen(function* () {
				const cause = Cause.fail(new Error(text));
				const [error, warning, debug, ...info] = yield* logged(
					Effect.all([
						Effect.logError("m", cause),
						Effect.logWarning(cause),
						Effect.logDebug("m", cause),
						Effect.logInfo("m", cause),
						Effect.logInfo(cause),
					]),
				);
				const commands = [error, warning, debug];
				assert.deepStrictEqual(commands, [
					WorkflowCommand.error(`m: ${text}`),
					WorkflowCommand.warning(text),
					WorkflowCommand.debug(`m: ${text}`),
				]);
				for (const command of commands) assert.notMatch(command ?? "", /[\r\n]/, "one physical line, so one command");
				assert.lengthOf(info, 2);
				assert.deepStrictEqual(commandLines(info.join("\n")), []);
				// The neutralizer writes every line break as LF, and adds its marker.
				const kept = text.replaceAll(/\r\n?/g, "\n");
				for (const line of info) assert.include(line.replaceAll(MARK, ""), kept, "the text itself is kept");
			}),
		);
	}

	it.effect("a percent sign is escaped, so an encoded newline stays text", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* logged(Effect.logError("m", Cause.fail("b%0A::error::x"))), [
				"::error::m: b%250A::error::x",
			]);
		}),
	);
});

describe("inside a step", () => {
	it.effect("a warning goes out at once with its reason, and a lower level's reason is detail", () =>
		live(
			Effect.gen(function* () {
				const logger = yield* ActionLogger;
				yield* logger.step(
					"resolve",
					Effect.gen(function* () {
						yield* Effect.logWarning("feed down", Cause.fail(new Error("503\n::error::x")));
						yield* Effect.logDebug("cache miss", Cause.fail(new Error("two\n::add-mask::lines")));
					}),
				);
				const captured = yield* lines;
				assert.strictEqual(captured[0], "::warning::feed down: 503%0A::error::x");
				const rest = captured.slice(1).join("\n");
				assert.include(rest, "cache miss: two");
				assert.include(rest.replaceAll(MARK, ""), "::add-mask::lines");
				// The one real command left is the fold.
				assert.deepStrictEqual(
					commandLines(rest).map((line) => line.split("::")[1]),
					["group", "endgroup"],
				);
				assert.include(rest, "1 warning");
			}),
		),
	);

	it.effect("the recording double's detail carries the reason too", () => {
		const { layer, entries } = ActionLogger.recording();
		return Effect.gen(function* () {
			const logger = yield* ActionLogger;
			yield* logger.step("resolve", Effect.logInfo("skipped", Cause.fail(new Error("offline"))));
			const [entry] = entries();
			assert.deepStrictEqual(entry?.kind === "step" ? entry.detail : undefined, ["skipped: offline"]);
		}).pipe(Effect.provide(layer));
	});
});
