import { inspect } from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { SpanCapture, SpawnFaults } from "@effected/testing";
import type { Layer, Stream } from "effect";
import { Cause, Effect, FileSystem, PlatformError, Redacted } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess, CommandLine } from "effect/process";
import { TestConsole } from "effect/testing";
import type { ActionCommandOptions } from "../src/index.js";
import { ActionLogger } from "../src/index.js";

/**
 * A failed `ActionLogger.command` says no more of its command than its own `$ …` log line does. The real spawner quotes
 * the whole command line into its error, and Node adds the raw arguments as `spawnargs`.
 */

const MARK = "ARGUMENT-MARK";
const MISSING = "no-such-program-here";

/** Every rendering of `value` a logger or a tracer could make, as one text. */
const renderings = (value: unknown): string =>
	[
		inspect(value, { depth: null, showHidden: true }),
		inspect(value, { depth: null, showHidden: true, customInspect: false }),
		JSON.stringify(value) ?? "",
		String(value),
	].join("\n");

/** Runs `command` to its failure inside a caller's span: the error, everything the span holds, and the log. */
const failing = (
	command: ChildProcess.Command,
	options?: ActionCommandOptions,
	spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner> = NodeServices.layer,
) =>
	Effect.gen(function* () {
		const { exit, spans } = yield* SpanCapture.run(
			ActionLogger.command(command, options ?? {}).pipe(Effect.withSpan("caller")),
		);
		assert.strictEqual(spans[0]?.outcome === "success", false, "control: the command failed");
		if (exit._tag !== "Failure") return assert.fail("the command did not fail");
		const error = Cause.findErrorOption(exit.cause);
		const log = (yield* TestConsole.logLines).map(String).join("\n");
		return { cause: exit.cause, error: error._tag === "Some" ? error.value : undefined, spans, log };
	}).pipe(Effect.provide(spawner));

const systemError = (error: unknown): PlatformError.SystemError => {
	if (!(error instanceof PlatformError.PlatformError) || error.reason._tag === "BadArgument") {
		return assert.fail(`not a system failure: ${inspect(error)}`);
	}
	return error.reason;
};

const code = (reason: PlatformError.SystemError) => (reason.cause as NodeJS.ErrnoException).code;

describe("a failed ActionLogger.command", () => {
	it.effect("with display, shows the display text and nothing of the real line, in the error and the span", () =>
		Effect.gen(function* () {
			const command = ChildProcess.make(`/no/${MARK}/program`, ["--token", MARK]);
			const { cause, error, spans, log } = yield* failing(command, { display: "publish the package" });
			const reason = systemError(error);
			assert.strictEqual(reason._tag, "NotFound");
			assert.strictEqual(code(reason), "ENOENT");
			assert.strictEqual(reason.message, "NotFound: ChildProcess.spawn (publish the package)");
			assert.include(log, "$ publish the package");
			for (const seen of [error, reason.cause, cause, spans]) assert.notInclude(renderings(seen), MARK);
			assert.notInclude(renderings(spans), "--token");
		}),
	);

	it.effect("without display, shows the line the log shows, and the program and errno alone in the cause", () =>
		Effect.gen(function* () {
			const command = ChildProcess.make(MISSING, ["plain arg", Redacted.make(MARK)]);
			const { error, spans, log } = yield* failing(command);
			const reason = systemError(error);
			const line = CommandLine.display([MISSING, "plain arg", Redacted.make(MARK)]);
			assert.include(log, `$ ${line}`);
			assert.strictEqual(reason.message, `NotFound: ChildProcess.spawn (${line})`);
			assert.strictEqual((reason.cause as Error).message, `"${MISSING}" failed (ENOENT)`);
			assert.strictEqual(code(reason), "ENOENT");
			assert.strictEqual(reason.syscall, "spawn");
			assert.notInclude(renderings(reason.cause), "plain arg");
			assert.notInclude(renderings(spans), MARK);
		}),
	);

	it.effect("a pipeline shows its display text alone", () =>
		Effect.gen(function* () {
			const command = ChildProcess.pipeTo(
				ChildProcess.make("node", ["-e", "0", MARK]),
				ChildProcess.make(MISSING, [MARK]),
			);
			const { error, spans } = yield* failing(command, { display: "pack | upload" });
			assert.include(systemError(error).message, "(pack | upload)");
			assert.notInclude(renderings([error, spans]), MARK);
		}),
	);

	it.effect("a finalizer that dies beside the failure does not bring the real line back", () =>
		Effect.gen(function* () {
			const { cause, spans } = yield* failing(
				ChildProcess.make(MISSING, [MARK]),
				{ display: "build" },
				SpawnFaults.dyingFinalizer(NodeServices.layer),
			);
			assert.isTrue(Cause.hasDies(cause), "control: the finalizer died");
			assert.notInclude(renderings([cause, spans]), MARK);
		}),
	);

	it.effect.skipIf(process.platform === "win32")("a signalled child still names its signal, and not its line", () =>
		Effect.gen(function* () {
			const command = ChildProcess.make("node", ["-e", "process.kill(process.pid, 'SIGTERM')", MARK]);
			const { error, spans } = yield* failing(command, { display: "serve" });
			const reason = systemError(error);
			assert.strictEqual(reason.method, "exitCode");
			assert.include((reason.cause as Error).message, "SIGTERM");
			assert.include(reason.message, "SIGTERM");
			assert.notInclude(renderings([error, spans]), MARK);
		}),
	);

	it.effect("a NUL argument fails as before, naming the argument by its place", () =>
		Effect.gen(function* () {
			const { error } = yield* failing(ChildProcess.make("node", [`${MARK}\0`]), { display: "build" });
			assert.include(String(error), "Argument 1 contains a NUL character");
			assert.notInclude(renderings(error), MARK);
		}),
	);

	it.effect("the command's own input stream keeps its failure as it was", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const stdin = fs.stream("/no/such/input") as Stream.Stream<Uint8Array, PlatformError.PlatformError>;
			const { error } = yield* failing(ChildProcess.make("node", ["-e", "process.stdin.resume()"], { stdin }), {
				display: "feed",
			});
			assert.include(systemError(error).message, "/no/such/input");
		}).pipe(Effect.provide(NodeServices.layer)),
	);
});
