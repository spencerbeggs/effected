import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber, Layer } from "effect";
import { ChildProcess, CommandLine } from "effect/process";
import { TestClock, TestConsole } from "effect/testing";
import { runCommand } from "../src/ActionLogger.js";
import { ActionEnvironment, ActionLogger, CommandOutputLimitError } from "../src/index.js";
import { commandLines } from "./helpers/runnerCommands.js";

// biome-ignore lint/suspicious/noControlCharactersInRegex: the colour codes are exactly what is being stripped
const SGR = /\x1b\[[0-9;]*m/g;
const lines = Effect.map(TestConsole.logLines, (captured) => captured.map((line) => String(line).replace(SGR, "")));

const live = <A, E, R>(program: Effect.Effect<A, E, R>) =>
	program.pipe(
		Effect.provide(
			Layer.mergeAll(
				ActionLogger.layer.pipe(Layer.provide(ActionEnvironment.layerTest({}))),
				ActionLogger.layerLogger,
				NodeServices.layer,
			),
		),
	);

const script = "console.log('out line'); console.error('err line'); process.exit(3)";

describe("ActionLogger.command", () => {
	it.effect("records the command line, both streams and the exit code in a step's detail", () =>
		live(
			Effect.gen(function* () {
				const logger = yield* ActionLogger;
				const result = yield* logger.step("run", ActionLogger.command(ChildProcess.make("node", ["-e", script])));
				assert.strictEqual(result.exitCode, 3);
				assert.strictEqual(result.stdout.trim(), "out line");
				assert.strictEqual(result.stderr.trim(), "err line");
				const captured = yield* lines;
				assert.strictEqual(captured[0]?.startsWith("::group::"), true);
				const body = captured.slice(1, -1);
				assert.strictEqual(body[0], `$ ${CommandLine.display(["node", "-e", script])}`);
				assert.sameMembers(body.slice(1, 3), ["out line", "err line"]);
				assert.strictEqual(body[3], "exit 3");
			}),
		),
	);

	it.effect("collects stderr whole and apart from stdout, so a failure can be classified from it", () =>
		live(
			Effect.gen(function* () {
				// npm's shape: a failing install writes its error code to stderr, and only there.
				const npmLike = [
					"process.stdout.write('progress 1\\nprogress 2\\n');",
					"process.stderr.write('npm error code ETARGET\\n');",
					"process.stderr.write('npm error notarget No matching version\\n');",
					"process.exit(1)",
				].join(" ");
				const failed = yield* ActionLogger.command(ChildProcess.make("node", ["-e", npmLike]), { display: "x" });
				assert.strictEqual(failed.exitCode, 1);
				assert.strictEqual(failed.stderr, "npm error code ETARGET\nnpm error notarget No matching version\n");
				assert.strictEqual(failed.stdout, "progress 1\nprogress 2\n");
				assert.notInclude(failed.stdout, "ETARGET");
				// A child that writes nothing to stderr resolves with an empty string, not a missing field.
				const quiet = yield* ActionLogger.command(ChildProcess.make("node", ["-e", "console.log('ok')"]), {
					display: "y",
				});
				assert.strictEqual(quiet.stderr, "");
				assert.strictEqual(quiet.stdout, "ok\n");
			}),
		),
	);

	it.effect("shows the display text instead of the command line", () =>
		live(
			Effect.gen(function* () {
				yield* (yield* ActionLogger).step(
					"run",
					ActionLogger.command(ChildProcess.make("node", ["-e", "0"]), { display: "build it" }),
				);
				assert.include(yield* lines, "$ build it");
			}),
		),
	);

	it.effect("outside any step the lines print live", () =>
		live(
			Effect.gen(function* () {
				yield* ActionLogger.command(ChildProcess.make("node", ["-e", "console.log('hi')"]), { display: "x" });
				assert.deepStrictEqual(yield* lines, ["$ x", "hi", "exit 0"]);
			}),
		),
	);

	it.effect(
		"stops reading a pipe a grandchild still holds once the drain bound passes after the child exits",
		() =>
			live(
				Effect.gen(function* () {
					// The child writes, starts a grandchild that inherits stdout and stays alive, and exits.
					const parent = [
						"const { spawn } = require('node:child_process');",
						"spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: ['ignore', 'inherit', 'inherit'] }).unref();",
						"console.log('parent done');",
					].join(" ");
					const fiber = yield* Effect.forkChild(
						ActionLogger.command(ChildProcess.make("node", ["-e", parent]), { display: "x" }),
					);
					// Advance the test clock until the drain bound has passed after the real child's exit.
					for (let tries = 0; tries < 200 && fiber.pollUnsafe() === undefined; tries++) {
						yield* TestClock.withLive(Effect.sleep("25 millis"));
						yield* TestClock.adjust("10 seconds");
					}
					const result = yield* Fiber.join(fiber);
					assert.strictEqual(result.exitCode, 0);
					assert.strictEqual(result.stdout, "parent done\n");
					assert.strictEqual(result.stderr, "");
				}),
			),
		{ timeout: 10_000 },
	);

	it.effect("a hostile line from the child is never a workflow command", () =>
		live(
			Effect.gen(function* () {
				yield* ActionLogger.command(ChildProcess.make("node", ["-e", "console.log('::add-mask::secret')"]));
				const captured = (yield* TestConsole.logLines).map(String);
				assert.deepStrictEqual(commandLines(captured.join("\n")), [], JSON.stringify(captured));
				// The line still prints, neutralized, rather than being dropped.
				assert.isTrue(
					captured.some((line) => line.includes("add-mask") && line.includes("secret")),
					JSON.stringify(captured),
				);
			}),
		),
	);
});

/** A child that writes, leaves a grandchild holding its stdout and stderr, and exits: `sleep 600 & echo started`. */
const holdsPipes = [
	"const { spawn } = require('node:child_process');",
	"spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: ['ignore', 'inherit', 'inherit'] }).unref();",
	"console.log('started');",
].join(" ");

/** The test clock's pending sleeps, as durations from now in milliseconds. */
const pendingSleeps = TestClock.testClockWith((clock) =>
	Effect.sync(() => {
		const state = clock.stateUnsafe();
		return state.sleeps.map(([deadline]) => deadline - state.timestamp);
	}),
);

/** Waits on the live clock until the test clock holds a pending sleep. */
const awaitPendingSleep = Effect.gen(function* () {
	for (let tries = 0; tries < 400; tries++) {
		const sleeps = yield* pendingSleeps;
		if (sleeps.length > 0) return sleeps;
		yield* TestClock.withLive(Effect.sleep("25 millis"));
	}
	return yield* Effect.die("no pending sleep on the test clock");
});

describe("ActionLogger.command options", () => {
	it.effect(
		"the configured drain, not the default, bounds the wait on a pipe a grandchild holds",
		() =>
			live(
				Effect.gen(function* () {
					const fiber = yield* Effect.forkChild(
						ActionLogger.command(ChildProcess.make("node", ["-e", holdsPipes]), {
							display: "x",
							drain: "2 seconds",
							collect: false,
						}),
					);
					// The only sleep is the drain, armed once the child's exit is seen.
					assert.deepStrictEqual(yield* awaitPendingSleep, [2000]);
					yield* TestClock.adjust("1999 millis");
					yield* TestClock.withLive(Effect.sleep("50 millis"));
					assert.isUndefined(fiber.pollUnsafe(), "still reading before the drain has passed");
					yield* TestClock.adjust("1 millis");
					assert.deepStrictEqual(yield* Fiber.join(fiber), { exitCode: 0 });
					assert.deepStrictEqual(yield* lines, ["$ x", "started", "exit 0"]);
				}),
			),
		{ timeout: 15_000 },
	);

	it.effect(
		"a zero drain stops reading at the exit, with no sleep at all",
		() =>
			live(
				Effect.gen(function* () {
					const result = yield* ActionLogger.command(ChildProcess.make("node", ["-e", holdsPipes]), {
						display: "x",
						drain: 0,
						collect: false,
					});
					assert.deepStrictEqual(result, { exitCode: 0 });
				}),
			),
		{ timeout: 15_000 },
	);

	it.effect("collect: false logs every line and resolves with the exit code alone", () =>
		live(
			Effect.gen(function* () {
				const count = 5000;
				// The child sets its exit code and returns: `process.exit` drops what Node has not yet written to a pipe.
				const script = `for (let i = 0; i < ${count}; i++) console.log('line ' + i); console.error('to stderr'); process.exitCode = 4`;
				const result = yield* ActionLogger.command(ChildProcess.make("node", ["-e", script]), {
					display: "x",
					collect: false,
				});
				assert.deepStrictEqual(result, { exitCode: 4 });
				assert.deepStrictEqual(Object.keys(result), ["exitCode"]);
				const captured = yield* lines;
				assert.strictEqual(captured.length, count + 3);
				assert.strictEqual(captured[0], "$ x");
				assert.include(captured, "line 0");
				assert.include(captured, `line ${count - 1}`);
				assert.include(captured, "to stderr");
				assert.strictEqual(captured.at(-1), "exit 4");
			}),
		),
	);

	it.effect("a collect decided at run time resolves with whichever shape it chose", () =>
		live(
			Effect.gen(function* () {
				const run = (collect: boolean) =>
					ActionLogger.command(ChildProcess.make("node", ["-e", "console.log('hi')"]), { display: "x", collect });
				assert.deepStrictEqual(yield* run(false), { exitCode: 0 });
				assert.deepStrictEqual(yield* run(true), { exitCode: 0, stdout: "hi\n", stderr: "" });
			}),
		),
	);

	it.effect("collecting a stream past the limit fails typed, naming the stream, and stops the child", () =>
		live(
			Effect.gen(function* () {
				const big = (stream: string) => `process.${stream}.write('x'.repeat(100)); setInterval(() => {}, 1000)`;
				const out = yield* Effect.flip(
					runCommand(ChildProcess.make("node", ["-e", big("stdout")]), { display: "x" }, 10),
				);
				assert.instanceOf(out, CommandOutputLimitError);
				assert.strictEqual(out._tag, "CommandOutputLimitError");
				assert.strictEqual(out.stream, "stdout");
				assert.strictEqual(out.limit, 10);
				assert.include(out.message, "collect: false");
				const err = yield* Effect.flip(
					runCommand(ChildProcess.make("node", ["-e", big("stderr")]), { display: "x" }, 10),
				);
				assert.strictEqual(err._tag === "CommandOutputLimitError" ? err.stream : err._tag, "stderr");
			}),
		),
	);

	it.effect("collects up to the limit exactly, and collects nothing to limit with collect: false", () =>
		live(
			Effect.gen(function* () {
				const exact = yield* runCommand(
					ChildProcess.make("node", ["-e", "process.stdout.write('0123456789')"]),
					{ display: "x" },
					10,
				);
				assert.deepStrictEqual(exact, { exitCode: 0, stdout: "0123456789", stderr: "" });
				const unlimited = yield* runCommand(
					ChildProcess.make("node", ["-e", "process.stdout.write('x'.repeat(100))"]),
					{ display: "x", collect: false },
					10,
				);
				assert.deepStrictEqual(unlimited, { exitCode: 0 });
			}),
		),
	);

	it.effect("a line past the line limit is logged in marked pieces, collecting or not, and collected whole", () =>
		live(
			Effect.gen(function* () {
				const total = 200_000;
				// One line, no break, longer than the injected limit many times over, then a short line.
				const script = `process.stdout.write('x'.repeat(${total}) + '\\nend\\n')`;
				for (const collect of [true, false]) {
					const before = (yield* lines).length;
					const result = yield* runCommand(
						ChildProcess.make("node", ["-e", script]),
						{ display: "x", collect },
						1_000_000,
						64,
					);
					assert.strictEqual(result.exitCode, 0);
					if (collect) {
						assert.isTrue("stdout" in result && result.stdout === `${"x".repeat(total)}\nend\n`);
					} else {
						assert.deepStrictEqual(result, { exitCode: 0 });
					}
					const captured = (yield* lines).slice(before);
					const body = captured.slice(1, -2);
					assert.strictEqual(captured.at(-2), "end");
					assert.strictEqual(body.length, Math.ceil(total / 64));
					assert.strictEqual(body[0], "x".repeat(64));
					for (const line of body.slice(1)) assert.match(line, /^↪ x{1,64}$/);
					assert.strictEqual(body.map((line) => line.replace("↪ ", "")).join(""), "x".repeat(total));
				}
			}),
		),
	);

	it.effect("a cut that leaves a piece starting with a workflow command never writes one", () =>
		live(
			Effect.gen(function* () {
				// Cut at 8: one piece opens `::add-ma`, and another cut falls between `##` and `[`.
				const script = `process.stdout.write('a'.repeat(8) + '::add-mask::secret ' + 'b'.repeat(11) + '##[error]x\\n')`;
				yield* runCommand(ChildProcess.make("node", ["-e", script]), { display: "x", collect: false }, 1_000, 8);
				const captured = (yield* TestConsole.logLines).map(String);
				assert.deepStrictEqual(commandLines(captured.join("\n")), [], JSON.stringify(captured));
				assert.include(captured, "↪ ::add-ma", JSON.stringify(captured));
				assert.include(captured, "↪ bbbbbb##", JSON.stringify(captured));
				assert.include(captured, "↪ [error]x", JSON.stringify(captured));
			}),
		),
	);

	it.effect(
		"Effect.timeout bounds the run, and the scope's release stops the child",
		() =>
			live(
				Effect.gen(function* () {
					const script = "console.log(process.pid); setInterval(() => {}, 1000)";
					const fiber = yield* Effect.forkChild(
						ActionLogger.command(ChildProcess.make("node", ["-e", script]), { display: "x" }).pipe(
							Effect.timeout("5 seconds"),
							Effect.flip,
						),
					);
					let pid: number | undefined;
					for (let tries = 0; tries < 400 && pid === undefined; tries++) {
						yield* TestClock.withLive(Effect.sleep("25 millis"));
						const printed = (yield* lines).find((line) => /^\d+$/.test(line));
						pid = printed === undefined ? undefined : Number(printed);
					}
					assert.isDefined(pid);
					yield* TestClock.adjust("5 seconds");
					const error = yield* Fiber.join(fiber);
					assert.strictEqual(error._tag, "TimeoutError");
					assert.throws(() => process.kill(pid as number, 0));
					assert.notInclude(yield* lines, "exit 0");
				}),
			),
		{ timeout: 15_000 },
	);

	it.effect.skipIf(process.platform === "win32")("a child ended by a signal fails with PlatformError", () =>
		live(
			Effect.gen(function* () {
				const error = yield* Effect.flip(
					ActionLogger.command(ChildProcess.make("node", ["-e", "process.kill(process.pid, 'SIGKILL')"]), {
						display: "x",
						collect: false,
					}),
				);
				assert.strictEqual(error._tag, "PlatformError");
				assert.include(error.message, "SIGKILL");
			}),
		),
	);
});
