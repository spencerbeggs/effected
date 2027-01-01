import { inspect } from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import type { Duration } from "effect";
import { Cause, Effect, Exit, Option, Tracer } from "effect";
import { LspProbe, LspTestError } from "../src/testing.js";
import { fakeLspCommand } from "./helpers/fakeLsp.js";

/*
 * Nothing the server wrote is in what the `effected.lsp.LspProbe.initialize` span receives, on success or failure, by
 * any rendering of its exit a tracer could make, nor in its attributes or events. The caller still receives it: on
 * the result, and on the failure's `stderr` and `stdout`, which `messageWithOutput()` renders and `message` never does.
 */

const SPAN = "effected.lsp.LspProbe.initialize";
/** What `--stderr-mark` writes to stderr at startup. */
const STDERR_MARK = "LSP-STDERR-MARK";
/** In the fake server's `serverInfo.name`: a marker for the responses on stdout. */
const RESPONSE_MARK = "✓ 🚀";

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

/** Every rendering of a span a tracer or exporter could make, by name. */
const renderings = (span: Tracer.NativeSpan): ReadonlyArray<readonly [string, string]> => {
	const out: Array<readonly [string, string]> = [
		["attributes", inspect(span.attributes, { depth: null, showHidden: true })],
		["events", inspect(span.events, { depth: null, showHidden: true })],
	];
	if (span.status._tag !== "Ended") return out;
	const exit = span.status.exit;
	out.push(
		["exit-inspect", inspect(exit, { depth: null, showHidden: true })],
		["exit-json", JSON.stringify(exit) ?? ""],
		["exit-walk", ownStrings(exit).join("\n")],
	);
	if (Exit.isFailure(exit)) {
		for (const error of Cause.prettyErrors(exit.cause)) {
			out.push(["exit-error-message", error.message], ["exit-error-stack", error.stack ?? ""]);
		}
		out.push(["exit-pretty", Cause.pretty(exit.cause)]);
	}
	return out;
};

/** The renderings of the probe's span that hold any of `marks`, as `rendering: mark`. */
const leaksOf = (span: Tracer.NativeSpan, marks: ReadonlyArray<string>): ReadonlyArray<string> =>
	renderings(span).flatMap(([name, text]) =>
		marks.filter((mark) => text.includes(mark)).map((mark) => `${name}: ${mark}`),
	);

/** Runs the probe over the fake server with `flags` under a recording tracer: its exit and its ended span. */
const recorded = (flags: ReadonlyArray<string>, timeout?: Duration.Input) =>
	Effect.gen(function* () {
		const spans: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				spans.push(span);
				return span;
			},
		});
		const command = yield* fakeLspCommand(...flags);
		const exit = yield* Effect.exit(
			LspProbe.initialize(command, timeout === undefined ? {} : { timeout }).pipe(Effect.withTracer(tracer)),
		);
		const span = spans.find((candidate) => candidate.name === SPAN);
		if (span === undefined) return assert.fail(`no ${SPAN} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${SPAN} did not end`);
		return { exit, span };
	}).pipe(Effect.provide(NodeServices.layer));

/** The probe's typed failure, failing the test when the probe succeeded or failed otherwise. */
const failureOf = (exit: Exit.Exit<unknown, unknown>): LspTestError.LspTestError => {
	const failure = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
	if (!(failure instanceof LspTestError.LspTestError))
		return assert.fail(`expected an LspTestError, got ${inspect(exit)}`);
	return failure;
};

// The probe's timeout reads Clock, so every test runs under the real clock (`it.live`).
describe("the LspProbe.initialize span holds nothing the server wrote", () => {
	it.live("on success: the result reaches the caller, the span ends with a stand-in", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* recorded(["--stderr-mark"]);
			if (!Exit.isSuccess(exit)) return assert.fail(`the probe failed: ${inspect(exit)}`);
			assert.include(exit.value.stderr, STDERR_MARK);
			assert.include(JSON.stringify(exit.value.response), RESPONSE_MARK);
			assert.deepStrictEqual(leaksOf(span, [STDERR_MARK, RESPONSE_MARK]), []);
			assert.isTrue(span.status._tag === "Ended" && Exit.isSuccess(span.status.exit));
		}),
	);

	it.live("StreamEnded: the stderr reaches the caller on the failure's field, never its message or the span", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* recorded(["--stderr-mark", "--exit-early"]);
			const failure = failureOf(exit);
			assert.strictEqual(failure.reason, "StreamEnded");
			assert.include(failure.message, "exited with code 3");
			assert.include(failure.stderr ?? "", "fatal: config missing");
			assert.include(failure.stderr ?? "", STDERR_MARK);
			assert.notInclude(failure.message, STDERR_MARK);
			assert.include(failure.messageWithOutput(), failure.message);
			assert.include(failure.messageWithOutput(), "fatal: config missing");
			assert.deepStrictEqual(leaksOf(span, [STDERR_MARK, "fatal: config missing"]), []);
			// The span still ends as the same failure, without the output.
			assert.isTrue(span.status._tag === "Ended" && Exit.isFailure(span.status.exit));
			assert.include(renderings(span).find(([name]) => name === "exit-error-message")?.[1] ?? "", "exited with code 3");
		}),
	);

	it.live("TimedOut: the stderr so far reaches the caller on the failure's field, never its message or the span", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* recorded(["--stderr-mark", "--never-answer"], "500 millis");
			const failure = failureOf(exit);
			assert.strictEqual(failure.reason, "TimedOut");
			assert.include(failure.stderr ?? "", STDERR_MARK);
			assert.notInclude(failure.message, STDERR_MARK);
			assert.include(failure.messageWithOutput(), STDERR_MARK);
			assert.deepStrictEqual(leaksOf(span, [STDERR_MARK]), []);
		}),
	);

	it.live(
		"InvalidFrame: the stray stdout reaches the caller on the failure's field, never its message or the span",
		() =>
			Effect.gen(function* () {
				const { exit, span } = yield* recorded(["--stderr-mark", "--noise"]);
				const failure = failureOf(exit);
				assert.strictEqual(failure.reason, "InvalidFrame");
				assert.include(failure.message, "at byte 0");
				assert.include(failure.stdout ?? "", "server starting");
				assert.notInclude(failure.message, "server starting");
				assert.include(failure.messageWithOutput(), "server starting");
				assert.deepStrictEqual(leaksOf(span, [STDERR_MARK, "server starting"]), []);
			}),
	);

	it.live("NotJsonRpc: the body reaches the caller on the failure's field, never its message or the span", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* recorded(["--stderr-mark", "--not-jsonrpc"]);
			const failure = failureOf(exit);
			assert.strictEqual(failure.reason, "NotJsonRpc");
			assert.strictEqual(failure.stdout, "[1,2,3]");
			assert.notInclude(failure.message, "[1,2,3]");
			assert.deepStrictEqual(leaksOf(span, [STDERR_MARK, "[1,2,3]"]), []);
		}),
	);
});

describe("LspTestError.messageWithOutput", () => {
	it("is the message alone when the failure carries no output", () => {
		const failure = LspTestError.LspTestError.make({ reason: "TimedOut", message: "timed out waiting for x" });
		assert.strictEqual(failure.messageWithOutput(), "timed out waiting for x");
	});

	it("renders stderr before stdout, after the message and a colon", () => {
		const failure = LspTestError.LspTestError.make({
			reason: "StreamEnded",
			message: "ended",
			stderr: "err\n",
			stdout: "out",
		});
		assert.strictEqual(failure.messageWithOutput(), "ended:\nerr");
		const blank = LspTestError.LspTestError.make({
			reason: "InvalidFrame",
			message: "bad",
			stderr: "  ",
			stdout: '"noise"',
		});
		assert.strictEqual(blank.messageWithOutput(), 'bad:\n"noise"');
	});

	it("renders only the last 2000 characters, marking the cut", () => {
		const failure = LspTestError.LspTestError.make({
			reason: "StreamEnded",
			message: "ended",
			stderr: `HEAD${"x".repeat(2000)}`,
		});
		const rendered = failure.messageWithOutput();
		assert.notInclude(rendered, "HEAD");
		assert.include(rendered, "[4 chars truncated from head]");
		assert.isTrue(rendered.endsWith("x".repeat(2000)));
	});
});
