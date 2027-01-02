// @module-tag e2e
// What a command that never started says about its arguments, through the real Node spawner: the platform's own error
// holds the whole command line in its message, its fields and Node's `spawnargs`, which no scripted spawner would show.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { SpanCapture, SpawnFaults } from "@effected/testing";
import type { Stdio } from "effect";
import { Cause, Effect, Exit, Layer, Option, PlatformError, Redacted, Result, Schema, Stream } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import * as CommandError from "../../src/CommandError.js";
import * as LocalExec from "../../src/LocalExec.js";
import { NodeRunOnce } from "../../src/node.js";
import * as Redaction from "../../src/Redaction.js";
import * as Run from "../../src/Run.js";
import * as RunOnce from "../../src/RunOnce.js";
import * as Tool from "../../src/Tool.js";
import * as ToolDiscovery from "../../src/ToolDiscovery.js";

const MISSING = "no-such-executable-effected";
const MARK = "M4RKER";
/** A quote, a space and a line break: a shell-quoted rendering of this is not the text itself. */
const SECRET = `it's a ${MARK}\nsecret`;

type Member = (
	command: ChildProcess.Command,
	options?: Pick<Run.Options, "redact">,
) => Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio>;

/** Every member that can fail to start a child and takes `Run.Options.redact`. */
const REDACTING: ReadonlyArray<readonly [string, Member]> = [
	["collect", Run.collect],
	["collectTee", Run.collectTee],
	["bytes", Run.bytes],
	["text", Run.text],
	["lines", Run.lines],
	["json", (command, options) => Run.json(command, Schema.Unknown, options)],
	["jsonLine", (command, options) => Run.jsonLine(command, Schema.Unknown, options)],
	["exitCode", Run.exitCode],
	["succeeds", Run.succeeds],
	["stream", (command, options) => Stream.runDrain(Run.stream(command, options))],
];

/** Every member that starts a child. */
const MEMBERS: ReadonlyArray<readonly [string, Member]> = [
	...REDACTING,
	["detach", (command) => Run.detach(command)],
	["detachSettled", (command) => Run.detachSettled(command, { settle: "1 second" })],
];

/** The marker in any rendering of `value`: inspected with and without custom inspection, as JSON, pretty. */
const leaksOf = (value: unknown): ReadonlyArray<string> => {
	const all = { depth: null, showHidden: true, maxStringLength: null, maxArrayLength: null } as const;
	const renderings: Array<readonly [string, string]> = [
		["inspect", inspect(value, all)],
		["inspect-raw", inspect(value, { ...all, customInspect: false })],
		["json", JSON.stringify(value) ?? ""],
		["string", String(value)],
	];
	if (Exit.isExit(value) && Exit.isFailure(value)) {
		renderings.push(["pretty", Cause.pretty(value.cause)]);
		const errors = value.cause.reasons.flatMap((reason) =>
			reason._tag === "Fail" ? [reason.error] : reason._tag === "Die" ? [reason.defect] : [],
		);
		for (const error of errors)
			if (error instanceof Error) renderings.push(["stack", `${error.message}${error.stack}`]);
	}
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

/** Runs `program` over the real spawner (or `spawner`), and answers its exit and where it or a span holds the marker. */
const record = (
	program: Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio>,
	spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner> = NodeServices.layer,
) =>
	Effect.gen(function* () {
		const exit = yield* Effect.exit(program).pipe(Effect.provide(Layer.merge(NodeServices.layer, spawner)));
		const spans = yield* (yield* SpanCapture).spans;
		const leaks = [
			...leaksOf(exit).map((name) => `caller ${name}`),
			...spans.flatMap((span) => [
				...leaksOf(Option.getOrUndefined(span.exit)).map((name) => `${span.name} ${name}`),
				...leaksOf([...span.attributes]).map((name) => `${span.name} attributes ${name}`),
			]),
		];
		return { exit, leaks };
	}).pipe(Effect.provide(SpanCapture.layer));

/** The typed `"spawn"` failure of `exit`. */
const spawnFailure = (exit: Exit.Exit<unknown, unknown>): CommandError.CommandFailedError => {
	const error = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
	if (!(error instanceof CommandError.CommandFailedError))
		return assert.fail(`no CommandFailedError: ${inspect(exit)}`);
	assert.strictEqual(error.kind, "spawn");
	return error;
};

/** Asserts a run that never started and that nothing it left holds the marker. */
const assertClean = (name: string, recorded: { exit: Exit.Exit<unknown, unknown>; leaks: ReadonlyArray<string> }) => {
	if (name === "succeeds") assert.deepStrictEqual(recorded.exit, Exit.succeed(false));
	else spawnFailure(recorded.exit);
	assert.deepStrictEqual(recorded.leaks, []);
};

describe("a declared secret on a command that never started", () => {
	for (const [name, run] of MEMBERS) {
		it.effect(`Run.${name}: a Redacted argument is nowhere`, () =>
			Effect.gen(function* () {
				assertClean(name, yield* record(run(ChildProcess.make(MISSING, [Redacted.make(SECRET)]))));
			}),
		);

		it.effect(`Run.${name}: the value of a secret-looking flag is nowhere`, () =>
			Effect.gen(function* () {
				assertClean(name, yield* record(run(ChildProcess.make(MISSING, ["--token", SECRET, `--password=${SECRET}`]))));
			}),
		);
	}

	for (const [name, run] of REDACTING) {
		const redact = [Redacted.make(SECRET)];
		it.effect(`Run.${name}: a redact-matched argument is nowhere`, () =>
			Effect.gen(function* () {
				assertClean(name, yield* record(run(ChildProcess.make(MISSING, [SECRET, `--url=${SECRET}@host`]), { redact })));
			}),
		);

		it.effect(`Run.${name}: a redact-matched part of a shell string is nowhere`, () =>
			Effect.gen(function* () {
				const script = ChildProcess.make(`deploy --key "${SECRET}"`, [], { shell: `/${MISSING}` });
				assertClean(name, yield* record(run(script, { redact })));
			}),
		);

		it.effect(`Run.${name}: a redact-matched argument of a pipeline is nowhere`, () =>
			Effect.gen(function* () {
				const pipeline = ChildProcess.make(MISSING, [SECRET]).pipe(ChildProcess.pipeTo(ChildProcess.make(MISSING, [])));
				assertClean(name, yield* record(run(pipeline, { redact })));
			}),
		);
	}

	// A finalizer that dies beside the failure turns it into a defect, which no typed handler sees.
	for (const [name, run] of MEMBERS) {
		it.effect(`Run.${name}: nor in a failure that arrives as a defect`, () =>
			Effect.gen(function* () {
				const { exit, leaks } = yield* record(
					run(ChildProcess.make(MISSING, ["--token", SECRET])),
					SpawnFaults.dyingFinalizer(NodeServices.layer),
				);
				assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
				assert.deepStrictEqual(leaks, []);
			}),
		);
	}

	it.effect("ToolDiscovery: the value of a probe's secret-looking flag is nowhere", () =>
		Effect.gen(function* () {
			const probe = Effect.gen(function* () {
				const discovery = yield* ToolDiscovery.ToolDiscovery;
				return yield* discovery.resolve(
					Tool.make(MISSING, { version: Tool.VersionNone.make({ flag: `--token ${MARK}` }) }),
				);
			}).pipe(Effect.provide(ToolDiscovery.layer.pipe(Layer.provide(LocalExec.layerNoop))));
			const { exit, leaks } = yield* record(probe);
			assert.isTrue(Exit.isFailure(exit));
			assert.deepStrictEqual(leaks, []);
		}),
	);
});

describe("what a failed start still says", () => {
	for (const [name, run] of MEMBERS) {
		if (name === "succeeds") continue;
		it.effect(`Run.${name}: the platform's facts, and a plain argument as args shows it`, () =>
			Effect.gen(function* () {
				const { exit } = yield* record(run(ChildProcess.make(MISSING, ["plain", "--token", SECRET])));
				const error = spawnFailure(exit);
				assert.deepStrictEqual(error.args, ["plain", "--token", Redaction.REDACTED]);
				assert.isTrue(error.notFound);
				if (!(error.cause instanceof PlatformError.PlatformError)) return assert.fail("the cause changed its class");
				const { reason } = error.cause;
				if (reason._tag === "BadArgument") return assert.fail("the reason changed its class");
				assert.strictEqual(reason.module, "ChildProcess");
				assert.strictEqual(reason.method, "spawn");
				assert.strictEqual(reason.syscall, `spawn ${MISSING}`);
				assert.strictEqual(reason.pathOrDescriptor, `${MISSING} plain --token ${Redaction.REDACTED}`);
				const thrown = reason.cause as NodeJS.ErrnoException;
				assert.instanceOf(thrown, Error);
				assert.strictEqual(thrown.message, `spawn ${MISSING} ENOENT`);
				assert.strictEqual(thrown.code, "ENOENT");
				assert.isBelow(Number(thrown.errno), 0);
				assert.strictEqual(thrown.syscall, `spawn ${MISSING}`);
				assert.strictEqual(thrown.path, MISSING);
				assert.notProperty(thrown, "spawnargs");
			}),
		);
	}

	it.effect("a refused argument keeps its description", () =>
		Effect.gen(function* () {
			const { exit } = yield* record(Run.collect(ChildProcess.make(MISSING, ["nul\0"])));
			const error = spawnFailure(exit);
			assert.isFalse(error.notFound);
			assert.include(String((error.cause as Error).message), "Argument 1 contains a NUL character");
		}),
	);

	it.effect("a missing working directory is still named", () =>
		Effect.gen(function* () {
			const cwd = join(tmpdir(), MISSING);
			const { exit } = yield* record(Run.collect(ChildProcess.make(process.execPath, ["--version"], { cwd })));
			assert.include(String((spawnFailure(exit).cause as Error).message), cwd);
		}),
	);
});

describe("RunOnce.commandSync over the real spawnSync", () => {
	/** The failure of `argv` run once in a lock directory of its own. */
	const failed = (argv: readonly [string, ...Array<string>]): CommandError.CommandFailedError => {
		const dir = mkdtempSync(join(tmpdir(), "effected-spawn-failure-"));
		try {
			const result = RunOnce.commandSync({ key: "k", dir }, NodeRunOnce.host, {
				argv,
				redact: [Redacted.make(SECRET)],
			});
			return Result.isFailure(result) ? result.failure : assert.fail("the command ran");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	};

	it("holds no redact-matched argument and no secret-looking flag's value, and keeps the errno facts", () => {
		const error = failed([MISSING, SECRET, "--token", MARK]);
		assert.strictEqual(error.kind, "spawn");
		assert.deepStrictEqual(leaksOf(error), []);
		assert.instanceOf(error.cause, Error);
		assert.strictEqual((error.cause as NodeJS.ErrnoException).code, "ENOENT");
		assert.strictEqual((error.cause as NodeJS.ErrnoException).path, MISSING);
	});

	it("nor when spawnSync throws, quoting the argument it refused", () => {
		const error = failed([MISSING, `${SECRET}\0`]);
		assert.strictEqual(error.kind, "spawn");
		assert.strictEqual((error.cause as NodeJS.ErrnoException).code, "ERR_INVALID_ARG_VALUE");
		assert.include((error.cause as Error).message, "without null bytes");
		assert.include(String((error.cause as Error).stack), "\n    at ");
		assert.deepStrictEqual(leaksOf(error), []);
	});
});
