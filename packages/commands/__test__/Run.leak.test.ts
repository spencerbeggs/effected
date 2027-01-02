import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, Effect, Exit, Fiber, Layer, Option, Schema, Sink, Stdio, Stream, Tracer } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import * as CommandError from "../src/CommandError.js";
import * as LocalExec from "../src/LocalExec.js";
import * as Run from "../src/Run.js";
import * as RunOnce from "../src/RunOnce.js";
import * as Tool from "../src/Tool.js";
import * as ToolDiscovery from "../src/ToolDiscovery.js";
import { ScriptedSpawner } from "../src/testing.js";

/**
 * A child's captured output never reaches what a span records. Every `Run` member is a span, and a span ends with the
 * run's exit, so an error whose `message` repeats the child's output would hand that output to an exporter before any
 * caller could catch the error. The output stays on the error's `stdout` and `stderr` fields.
 */

const OUT = "SECRET-OUT";
const ERR = "SECRET-ERR";

const command = ChildProcess.make("tool", ["--version"]);

/**
 * What an exporter writes for a span's exit, one string per rendering: the message and stack of each error core's
 * `Cause.prettyErrors` makes (what the OTLP exporter records as the status message, `exception.message` and
 * `exception.stacktrace`), and the whole `Cause.pretty` text.
 */
const rendered = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	if (Exit.isSuccess(exit)) return [];
	const errors = Cause.prettyErrors(exit.cause);
	return [...errors.flatMap((error) => [error.message, error.stack ?? ""]), Cause.pretty(exit.cause)];
};

/** Runs `program` over a scripted child and answers its failure with the rendered exit of the span named `name`. */
const spanExit = <A, E>(
	name: string,
	program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>,
	result: ScriptedSpawner.ScriptResult,
) =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const error = yield* Effect.flip(
			program.pipe(Effect.provide(ScriptedSpawner.make(() => result).layer), Effect.withTracer(tracer)),
		);
		const span = started.find((candidate) => candidate.name === name);
		if (span === undefined) return assert.fail(`no ${name} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${name} did not end`);
		return { error, texts: rendered(span.status.exit) };
	});

const Payload = Schema.Struct({ ok: Schema.Boolean });

const quietStdio = Stdio.layerTest({ stdout: () => Sink.drain, stderr: () => Sink.drain });

const signaled: ScriptedSpawner.ScriptResult = { stdout: OUT, stderr: ERR, signal: "SIGKILL" };
const nonZero: ScriptedSpawner.ScriptResult = { stdout: OUT, stderr: ERR, exit: 3 };

const cases: ReadonlyArray<
	readonly [
		string,
		string,
		Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner>,
		ScriptedSpawner.ScriptResult,
	]
> = [
	["collect, a signal exit", "effected.commands.Run.collect", Run.collect(command), signaled],
	[
		"collectTee, a signal exit",
		"effected.commands.Run.collectTee",
		Run.collectTee(command).pipe(Effect.provide(quietStdio)),
		signaled,
	],
	["exitCode, a signal exit", "effected.commands.Run.exitCode", Run.exitCode(command), signaled],
	["text, a non-zero exit", "effected.commands.Run.text", Run.text(command), nonZero],
	["lines, a non-zero exit", "effected.commands.Run.lines", Run.lines(command), nonZero],
	["bytes, a non-zero exit", "effected.commands.Run.bytes", Run.bytes(command), nonZero],
	["json, a non-zero exit", "effected.commands.Run.json", Run.json(command, Payload), nonZero],
	// No stdout line at all, so the failure's `cause` quotes nothing either: a line that is not JSON or does not decode
	// leaves the parse or decode failure as the `cause`, whose own text can quote that line.
	[
		"jsonLine, no payload",
		"effected.commands.Run.jsonLine",
		Run.jsonLine(command, Payload),
		{ stdout: "", stderr: ERR, exit: 3 },
	],
	["jsonLine, a signal exit", "effected.commands.Run.jsonLine", Run.jsonLine(command, Payload), signaled],
];

describe("a child's output stays out of the span's exit", () => {
	for (const [label, name, program, result] of cases) {
		it.effect(`Run.${label}`, () =>
			Effect.gen(function* () {
				const { error, texts } = yield* spanExit(name, program, result);
				// The control: the span did end with the failure, and the output is still on the error's fields.
				assert.isAbove(texts.length, 0);
				assert.isTrue(texts.some((text) => text.includes('Command "tool')));
				if (!(error instanceof CommandError.CommandFailedError || error instanceof CommandError.CommandOutputError)) {
					return assert.fail(`expected a command error, got ${String(error)}`);
				}
				assert.strictEqual(error.stderr, ERR);
				for (const text of texts) {
					assert.notInclude(text, OUT);
					assert.notInclude(text, ERR);
				}
			}),
		);
	}
});

describe("messageWithOutput renders the tail on request", () => {
	it("a CommandFailedError adds the stderr tail to its message", () => {
		const error = CommandError.signaled(command, { signal: "SIGKILL", stdout: OUT, stderr: ERR });
		assert.notInclude(error.message, ERR);
		assert.strictEqual(error.messageWithOutput(), `${error.message}:\n${ERR}`);
	});

	it("falls back to stdout when stderr is empty, and adds nothing when neither stream has text", () => {
		const quietErr = CommandError.signaled(command, { signal: "SIGKILL", stdout: OUT, stderr: "  " });
		assert.strictEqual(quietErr.messageWithOutput(), `${quietErr.message}:\n${OUT}`);
		const silent = CommandError.signaled(command, { signal: "SIGKILL", stdout: "", stderr: "" });
		assert.strictEqual(silent.messageWithOutput(), silent.message);
	});

	it("bounds the tail to its last 2000 characters", () => {
		const long = `${"a".repeat(500)}${"b".repeat(2000)}`;
		const error = CommandError.signaled(command, { signal: "SIGKILL", stdout: "", stderr: long });
		const rendered = error.messageWithOutput();
		assert.include(rendered, "500 chars truncated from head");
		assert.isTrue(rendered.endsWith("b".repeat(2000)));
		assert.notInclude(rendered, "aaaa");
	});

	it("a CommandOutputError adds its stderr tail", () => {
		const error = CommandError.CommandOutputError.make({ kind: "notJson", command: "tool", exitCode: 7, stderr: ERR });
		assert.notInclude(error.message, ERR);
		assert.include(error.message, "(exit 7)");
		assert.strictEqual(error.messageWithOutput(), `${error.message}:\n${ERR}`);
	});
});

/*
 * Nothing a child printed is in what any `effected.commands.*` span receives: not its exit, failure or success, not
 * its attributes, not its events. A tracer may inspect or serialize the exit object itself, so every rendering of it
 * is checked, and a walk of its own property values. The caller still receives the output, on the error or the value.
 */

/** Short enough that a JSON parse failure quotes the whole line when the line is the marker alone. */
const MARK = "CHLD-MARK";

const decoder = new TextDecoder();

/** Every string reachable through own property values (symbols and non-enumerables included), map and set entries. */
const ownStrings = (root: unknown): ReadonlyArray<string> => {
	const found: Array<string> = [];
	const seen = new WeakSet<object>();
	const stack: Array<unknown> = [root];
	while (stack.length > 0) {
		const value = stack.pop();
		if (typeof value === "string") {
			found.push(value);
			continue;
		}
		if (typeof value !== "object" || value === null || seen.has(value)) continue;
		seen.add(value);
		if (value instanceof Uint8Array) {
			found.push(decoder.decode(value));
			continue;
		}
		if (value instanceof Map) for (const [key, entry] of value) stack.push(key, entry);
		if (value instanceof Set) for (const entry of value) stack.push(entry);
		for (const key of Reflect.ownKeys(value)) {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			if (descriptor !== undefined && "value" in descriptor) stack.push(descriptor.value);
		}
	}
	return found;
};

/** The renderings of `exit` that hold the marker, by name. */
const leaksOf = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	const renderings: Array<readonly [string, string]> = [
		["inspect", inspect(exit, { depth: null, showHidden: true })],
		["json", JSON.stringify(exit) ?? ""],
		["walk", ownStrings(exit).join("\n")],
	];
	if (Exit.isFailure(exit)) renderings.push(["pretty", Cause.pretty(exit.cause)]);
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

/** The marker anywhere a span holds it: its exit's renderings, its attributes, its events. */
const spanLeaks = (span: Tracer.NativeSpan): ReadonlyArray<string> => {
	const found: Array<string> = [];
	if (span.status._tag === "Ended") found.push(...leaksOf(span.status.exit).map((name) => `exit-${name}`));
	if (inspect(span.attributes, { depth: null, showHidden: true }).includes(MARK)) found.push("attributes");
	if (inspect(span.events, { depth: null, showHidden: true }).includes(MARK)) found.push("events");
	return found;
};

/** The failure of an exit, when it failed with one. */
const failureOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;

interface Recorded {
	readonly exit: Exit.Exit<unknown, unknown>;
	readonly spans: ReadonlyArray<Tracer.NativeSpan>;
}

/** Runs `program` under a recording tracer, driving the clock past any timeout, and answers its exit and spans. */
const record = (program: Effect.Effect<unknown, unknown>): Effect.Effect<Recorded> =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const fiber = yield* Effect.forkChild(Effect.exit(program.pipe(Effect.withTracer(tracer))));
		yield* TestClock.adjust("1 minute");
		const exit = yield* Fiber.join(fiber);
		return { exit, spans: started.filter((span) => span.name.startsWith("effected.commands.")) };
	});

/**
 * Asserts the rule for one recorded run: every package span ended and holds no marker; the named span ended the way
 * the caller's run did (a failure of the same `_tag` and `kind`); and the caller holds the marker exactly when `holds`.
 */
const assertClean = (recorded: Recorded, name: string, holds: boolean) => {
	const named = recorded.spans.find((span) => span.name === name);
	if (named === undefined) return assert.fail(`no ${name} span`);
	if (named.status._tag !== "Ended") return assert.fail(`${name} did not end`);
	for (const span of recorded.spans) {
		assert.strictEqual(span.status._tag, "Ended", `${span.name} did not end`);
		assert.deepStrictEqual(spanLeaks(span), [], `${span.name} holds the child's output`);
	}
	assert.strictEqual(named.status.exit._tag, recorded.exit._tag);
	const theirs = failureOf(recorded.exit);
	const ours = failureOf(named.status.exit);
	if (theirs !== undefined) {
		assert.isDefined(ours);
		const tagOf = (error: unknown) => (error as { readonly _tag?: unknown })._tag;
		const kindOf = (error: unknown) => (error as { readonly kind?: unknown }).kind;
		assert.strictEqual(tagOf(ours), tagOf(theirs));
		assert.strictEqual(kindOf(ours), kindOf(theirs));
		// A command error's message never held output, so its stand-in reads the same.
		if (theirs instanceof CommandError.CommandFailedError || theirs instanceof CommandError.CommandOutputError) {
			assert.strictEqual((ours as Error).message, theirs.message);
		}
	}
	// The control: the caller still receives what the child printed, wherever this member hands it back.
	assert.strictEqual(leaksOf(recorded.exit).includes("walk"), holds, "what the caller receives");
};

const Note = Schema.Struct({ note: Schema.String });

type Member = (options: Run.Options) => Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner>;

const members: ReadonlyArray<readonly [string, Member]> = [
	["collect", (options) => Run.collect(command, options)],
	["collectTee", (options) => Run.collectTee(command, options).pipe(Effect.provide(quietStdio))],
	["bytes", (options) => Run.bytes(command, options)],
	["text", (options) => Run.text(command, options)],
	["lines", (options) => Run.lines(command, options)],
	["json", (options) => Run.json(command, Note, options)],
	["jsonLine", (options) => Run.jsonLine(command, Note, options)],
	["exitCode", (options) => Run.exitCode(command, options)],
	["succeeds", (options) => Run.succeeds(command, options)],
];

interface Scenario {
	readonly label: string;
	readonly result: ScriptedSpawner.ScriptResult;
	readonly options: Run.Options;
	/** Whether the caller's result holds the marker, by member. */
	readonly holds: (member: string) => boolean;
}

const quiet = new Set(["exitCode", "succeeds"]);

const scenarios: ReadonlyArray<Scenario> = [
	{
		label: "a signalled child",
		result: { stdout: MARK, stderr: MARK, signal: "SIGKILL" },
		options: {},
		holds: (member) => member !== "succeeds",
	},
	{
		label: "a non-zero child",
		result: { stdout: MARK, stderr: MARK, exit: 7 },
		options: {},
		holds: (member) => !quiet.has(member),
	},
	{
		label: "an over-large output",
		result: { stdout: `${MARK}${"x".repeat(2000)}`, stderr: MARK },
		options: { maxOutputBytes: 1024 },
		holds: () => false,
	},
	{
		label: "a timeout",
		result: { stdout: MARK, stderr: MARK, hang: true },
		options: { timeout: "1 second", killGrace: "1 second" },
		holds: () => false,
	},
	{
		label: "a zero exit whose output is the value",
		result: { stdout: JSON.stringify({ note: MARK }), stderr: MARK },
		options: {},
		holds: (member) => !quiet.has(member),
	},
];

const scripted = (result: ScriptedSpawner.ScriptResult) => ScriptedSpawner.make(() => result).layer;

describe("no effected.commands span receives what a child printed", () => {
	for (const [member, run] of members) {
		for (const scenario of scenarios) {
			it.effect(`Run.${member}, ${scenario.label}`, () =>
				Effect.gen(function* () {
					const recorded = yield* record(run(scenario.options).pipe(Effect.provide(scripted(scenario.result))));
					assertClean(recorded, `effected.commands.Run.${member}`, scenario.holds(member));
				}),
			);
		}
	}

	// The parse or decode failure can quote the line that failed: the caller gets it as the error's `cause`. A parse
	// failure quotes a short line whole, and a decode failure quotes whatever its check's message says.
	const Strict = Schema.Struct({
		note: Schema.String.check(Schema.makeFilter((note) => note.startsWith("v") || `not a version: ${note}`)),
	});
	const unusable: ReadonlyArray<readonly [string, ScriptedSpawner.ScriptResult, "notJson" | "schema"]> = [
		["stdout that is not JSON", { stdout: MARK, stderr: MARK }, "notJson"],
		["JSON that does not decode", { stdout: JSON.stringify({ note: MARK }), stderr: MARK }, "schema"],
	];
	const parsers: ReadonlyArray<readonly [string, Member]> = [
		["json", (options) => Run.json(command, Strict, options)],
		["jsonLine", (options) => Run.jsonLine(command, Strict, options)],
	];
	for (const [label, result, kind] of unusable) {
		for (const [member, run] of parsers) {
			it.effect(`Run.${member}, ${label}`, () =>
				Effect.gen(function* () {
					const recorded = yield* record(run({}).pipe(Effect.provide(scripted(result))));
					assertClean(recorded, `effected.commands.Run.${member}`, true);
					const error = failureOf(recorded.exit);
					if (!(error instanceof CommandError.CommandOutputError)) return assert.fail("expected a CommandOutputError");
					assert.strictEqual(error.kind, kind);
					assert.include(inspect(error.cause, { depth: null }), MARK);
				}),
			);
		}
	}

	it.effect("Run.detach, a started and a missing executable", () =>
		Effect.gen(function* () {
			const started = yield* record(Run.detach(command).pipe(Effect.provide(scripted({ stdout: MARK }))));
			assertClean(started, "effected.commands.Run.detach", false);
			const missing = yield* record(
				Run.detach(command).pipe(Effect.provide(scripted(ScriptedSpawner.notFound("tool")))),
			);
			assertClean(missing, "effected.commands.Run.detach", false);
		}),
	);

	it.effect("Run.detachSettled, a child that ended well and one that failed", () =>
		Effect.gen(function* () {
			const settled = (result: ScriptedSpawner.ScriptResult) =>
				record(Run.detachSettled(command, { settle: "1 second" }).pipe(Effect.provide(scripted(result))));
			assertClean(yield* settled({ stdout: MARK }), "effected.commands.Run.detachSettled", false);
			const failed = yield* settled({ stdout: MARK, stderr: MARK, exit: 1 });
			assertClean(failed, "effected.commands.Run.detachSettled", false);
			assert.isTrue(Exit.isFailure(failed.exit));
		}),
	);

	it.effect("Run.stream opens no span, and its lines reach the caller", () =>
		Effect.gen(function* () {
			const recorded = yield* record(
				Stream.runCollect(Run.stream(command)).pipe(Effect.provide(scripted({ stdout: `${MARK}\n`, stderr: MARK }))),
			);
			assert.deepStrictEqual(recorded.spans, []);
			assert.isTrue(leaksOf(recorded.exit).includes("walk"));
		}),
	);

	it.effect("Run.stream's failed exit holds none of what the child printed", () =>
		Effect.gen(function* () {
			for (const result of [
				{ stdout: `${MARK}\n`, stderr: MARK, exit: 3 },
				{ stdout: `${MARK}\n`, stderr: MARK, signal: "SIGKILL" },
			] satisfies ReadonlyArray<ScriptedSpawner.ScriptResult>) {
				const recorded = yield* record(
					Stream.runDrain(Run.stream(command, { includeStderr: true })).pipe(Effect.provide(scripted(result))),
				);
				assert.deepStrictEqual(recorded.spans, []);
				// The control: it did fail, with the exit's kind.
				const error = failureOf(recorded.exit);
				if (!(error instanceof CommandError.CommandFailedError)) return assert.fail("expected a CommandFailedError");
				assert.include(["nonZero", "signaled"], error.kind);
				assert.deepStrictEqual(leaksOf(recorded.exit), []);
				assert.notInclude(error.messageWithOutput(), MARK);
			}
		}),
	);

	const once = Layer.mergeAll(
		MemoryFileSystem.layer,
		RunOnce.layerLiveness({ pid: 7, host: "here", isAlive: () => true }),
	);

	it.effect("RunOnce.run, work whose value is a child's output", () =>
		Effect.gen(function* () {
			const recorded = yield* record(
				RunOnce.run({ key: "k", dir: "/locks" }, Run.collect(command)).pipe(
					Effect.provide(Layer.mergeAll(once, scripted({ stdout: MARK, exit: 7 }))),
				),
			);
			assertClean(recorded, "effected.commands.RunOnce.run", true);
		}),
	);

	it.effect("RunOnce.run, work that fails with a child's output", () =>
		Effect.gen(function* () {
			const recorded = yield* record(
				RunOnce.run({ key: "k", dir: "/locks" }, Run.text(command)).pipe(
					Effect.provide(Layer.mergeAll(once, scripted({ stdout: MARK, exit: 7 }))),
				),
			);
			assertClean(recorded, "effected.commands.RunOnce.run", true);
		}),
	);

	const pnpmLocal = LocalExec.layerFromContext(
		LocalExec.ExecContext.make({
			label: "pnpm",
			prefix: ["pnpm", "exec"],
			dlxPrefix: ["pnpm", "dlx"],
			scriptPrefix: ["pnpm", "run"],
			directory: "/repo",
		}),
	);
	// A version is read out of what the probe printed, so it is the child's output too.
	const probe = Tool.VersionFlag.make({ flag: "--version", pattern: `(${MARK}-\\d)` });
	const versions = (command: string): ScriptedSpawner.ScriptResult => ({
		stdout: command === "pnpm" ? `${MARK}-2` : `${MARK}-1`,
	});
	const discover = (onMismatch: "fail" | "preferLocal") =>
		Effect.gen(function* () {
			const discovery = yield* ToolDiscovery.ToolDiscovery;
			return yield* discovery.resolve(Tool.make("biome", { version: probe, onMismatch }));
		}).pipe(
			Effect.provide(
				ToolDiscovery.layer.pipe(Layer.provide(Layer.mergeAll(ScriptedSpawner.make(versions).layer, pnpmLocal))),
			),
		);

	it.effect("ToolDiscovery.resolve, a resolved tool whose version the child printed", () =>
		Effect.gen(function* () {
			assertClean(yield* record(discover("preferLocal")), "effected.commands.ToolDiscovery.resolve", true);
		}),
	);

	it.effect("ToolDiscovery.resolve, a mismatch whose versions the child printed", () =>
		Effect.gen(function* () {
			assertClean(yield* record(discover("fail")), "effected.commands.ToolDiscovery.resolve", true);
		}),
	);
});
