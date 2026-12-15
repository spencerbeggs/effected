// ErrorText: any value as error text, never throwing. The cause-chain walk itself is pinned by
// causeMessage.test.ts (the kit-wide suite every copy carries); this file pins the public surface.
import { assert, describe, it } from "@effect/vitest";
import { Cause, Data, Effect, Exit, Schema } from "effect";
import { ErrorText } from "../src/index.js";

describe("ErrorText.describe", () => {
	it("keeps strings and stringifies other primitives", () => {
		assert.strictEqual(ErrorText.describe("x"), "x");
		assert.strictEqual(ErrorText.describe(3), "3");
		assert.strictEqual(ErrorText.describe(false), "false");
		assert.strictEqual(ErrorText.describe(10n), "10");
		assert.strictEqual(ErrorText.describe(Symbol("s")), "Symbol(s)");
		assert.strictEqual(ErrorText.describe(undefined), "undefined");
		assert.strictEqual(ErrorText.describe(null), "null");
	});

	it("is the message of anything with a string message, without instanceof Error", () => {
		assert.strictEqual(ErrorText.describe(new Error("boom")), "boom");
		assert.strictEqual(ErrorText.describe({ message: "plain" }), "plain");
		assert.strictEqual(ErrorText.describe(new Error("")), "");
	});

	it("is JSON for a plain object or array", () => {
		assert.strictEqual(ErrorText.describe({ a: 1 }), '{"a":1}');
		assert.strictEqual(ErrorText.describe([1, 2]), "[1,2]");
	});

	it("never throws: a cycle, a bigint field, a throwing getter, a value with no prototype", () => {
		const cycle: Record<string, unknown> = {};
		cycle.self = cycle;
		assert.strictEqual(ErrorText.describe(cycle), "[object Object]");
		assert.strictEqual(ErrorText.describe({ n: 1n }), "[object Object]");
		const getter = Object.defineProperty({}, "message", {
			get() {
				throw new Error("no");
			},
		});
		assert.strictEqual(ErrorText.describe(getter), "{}");
		const hostile = Object.create(null) as object;
		Object.defineProperty(hostile, "toJSON", {
			value: () => {
				throw new Error("no");
			},
		});
		assert.strictEqual(ErrorText.describe(hostile), "[unprintable value]");
	});
});

// A defect needs no caller-side `instanceof Error` handling: these pin how each shape a caller holds reads.
describe("ErrorText.describe on a defect", () => {
	class Tagged extends Data.TaggedError("Tagged")<{ readonly n: number }> {}
	class Declared extends Schema.TaggedError<Declared>()("Declared", { n: Schema.Number }) {}
	class Spoken extends Schema.TaggedError<Spoken>()("Spoken", {}) {
		override get message(): string {
			return "spoken message";
		}
	}

	it("an Error defect is its message, never its name or stack", () => {
		assert.strictEqual(ErrorText.describe(new TypeError("x is not a function")), "x is not a function");
		assert.strictEqual(ErrorText.describe(new RangeError("too deep")), "too deep");
	});

	it("a non-Error defect is described as any value", () => {
		assert.strictEqual(ErrorText.describe("thrown string"), "thrown string");
		assert.strictEqual(ErrorText.describe(42), "42");
		assert.strictEqual(ErrorText.describe({ code: "E1" }), '{"code":"E1"}');
	});

	it("a tagged error with no message is its tag; one with a message is the message", () => {
		assert.strictEqual(ErrorText.describe(new Tagged({ n: 1 })), "Tagged");
		assert.strictEqual(ErrorText.describe(Declared.make({ n: 1 })), "Declared");
		assert.strictEqual(ErrorText.describe(Spoken.make({})), "spoken message");
		// A plain Error with an empty message has no tag to fall back on.
		assert.strictEqual(ErrorText.describe(new Error("")), "");
	});

	it("a Cause is its reasons in order: failure, defect and interruption", () => {
		assert.strictEqual(ErrorText.describe(Cause.die(new Error("boom"))), "boom");
		assert.strictEqual(ErrorText.describe(Cause.die("str")), "str");
		assert.strictEqual(ErrorText.describe(Cause.fail(new Tagged({ n: 1 }))), "Tagged");
		assert.strictEqual(ErrorText.describe(Cause.fail("bad")), "bad");
		assert.strictEqual(ErrorText.describe(Cause.interrupt()), "interrupted");
		assert.strictEqual(ErrorText.describe(Cause.empty), "[empty cause]");
		const mixed = Cause.combine(Cause.fail(Spoken.make({})), Cause.die(new Error("then a defect")));
		assert.strictEqual(ErrorText.describe(mixed), "spoken message; then a defect");
	});

	it("a defect inside a Cause keeps its cause chain", () => {
		const defect = new Error("load failed", { cause: new Error("ENOENT: no such file") });
		assert.strictEqual(ErrorText.describe(Cause.die(defect)), "load failed: ENOENT: no such file");
		assert.strictEqual(ErrorText.of(Cause.die(defect)), "load failed: ENOENT: no such file");
	});

	it.effect("what catchDefect and catchCause hand a caller reads the same way", () =>
		Effect.gen(function* () {
			const fromDefect = yield* Effect.die(new TypeError("bad wiring")).pipe(
				Effect.catchDefect((defect) => Effect.succeed(ErrorText.describe(defect))),
			);
			assert.strictEqual(fromDefect, "bad wiring");
			const fromCause = yield* Effect.die(new TypeError("bad wiring")).pipe(
				Effect.catchCause((cause) => Effect.succeed(ErrorText.describe(cause))),
			);
			assert.strictEqual(fromCause, "bad wiring");
		}),
	);
});

describe("ErrorText.describe on an Exit", () => {
	class Tagged extends Data.TaggedError("Tagged")<{ readonly n: number }> {}

	it("a failure reads exactly as its Cause, so a defect's message survives", () => {
		const cases: ReadonlyArray<Exit.Exit<never, unknown>> = [
			Exit.die(new Error("boom")),
			Exit.die("str"),
			Exit.fail(new Tagged({ n: 1 })),
			Exit.fail(new Error("load failed", { cause: new Error("ENOENT") })),
			Exit.failCause(Cause.interrupt()),
			Exit.failCause(Cause.combine(Cause.fail("bad"), Cause.die(new Error("then a defect")))),
		];
		for (const exit of cases) {
			if (!Exit.isFailure(exit)) return assert.fail("a failure");
			assert.strictEqual(ErrorText.describe(exit), ErrorText.describe(exit.cause));
			assert.strictEqual(ErrorText.of(exit), ErrorText.describe(exit.cause));
		}
		assert.strictEqual(ErrorText.describe(Exit.die(new Error("boom"))), "boom");
		assert.strictEqual(
			ErrorText.describe(Exit.fail(new Error("load failed", { cause: new Error("ENOENT") }))),
			"load failed: ENOENT",
		);
	});

	it("a success is succeeded, with the value's text when there is one", () => {
		assert.strictEqual(ErrorText.describe(Exit.void), "succeeded");
		assert.strictEqual(ErrorText.describe(Exit.succeed(undefined)), "succeeded");
		assert.strictEqual(ErrorText.describe(Exit.succeed(3)), "succeeded: 3");
		assert.strictEqual(ErrorText.describe(Exit.succeed("boom")), "succeeded: boom");
		assert.strictEqual(ErrorText.describe(Exit.succeed({ a: 1 })), 'succeeded: {"a":1}');
		assert.strictEqual(ErrorText.describe(Exit.succeed(null)), "succeeded: null");
		assert.strictEqual(ErrorText.of(Exit.succeed(3)), "succeeded: 3");
	});

	it.effect("what Effect.exit hands a caller reads the same way", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(Effect.die(new TypeError("bad wiring")));
			assert.strictEqual(ErrorText.describe(exit), "bad wiring");
		}),
	);
});

describe("ErrorText.causeMessage", () => {
	it("joins the chain nearest first, skipping text already spliced", () => {
		const driver = new Error("SQLITE_BUSY: database is locked");
		const outer = new Error("Failed to execute statement", {
			cause: new Error("Failed to execute statement", { cause: driver }),
		});
		assert.strictEqual(ErrorText.causeMessage(outer), "Failed to execute statement: SQLITE_BUSY: database is locked");
		assert.strictEqual(ErrorText.causeMessage({}), undefined);
		assert.strictEqual(ErrorText.causeMessage("thrown"), "thrown");
	});
});

describe("ErrorText.of", () => {
	it("is the cause chain's text when it has one", () => {
		const outer = new Error("load failed", { cause: new Error("ENOENT: no such file") });
		assert.strictEqual(ErrorText.of(outer), "load failed: ENOENT: no such file");
		assert.strictEqual(ErrorText.of("thrown"), "thrown");
	});

	it("falls back to describe when nothing along the chain has a message", () => {
		assert.strictEqual(ErrorText.of({ code: 7 }), '{"code":7}');
		assert.strictEqual(ErrorText.of(42), "42");
		assert.strictEqual(ErrorText.of(undefined), "undefined");
		assert.strictEqual(ErrorText.of(new Error("")), "");
	});

	it("is exactly causeMessage ?? describe, and never throws", () => {
		const throwingMessage = Object.defineProperty({}, "message", {
			get() {
				throw new Error("no");
			},
		});
		const noPrototype = Object.create(null) as object;
		for (const value of [throwingMessage, noPrototype, { message: "  " }, new Error("x", { cause: 1 })]) {
			assert.strictEqual(
				ErrorText.of(value),
				ErrorText.causeMessage(value) ?? ErrorText.describe(value),
				ErrorText.describe(value),
			);
		}
		assert.strictEqual(ErrorText.of(throwingMessage), "{}");
		assert.strictEqual(ErrorText.of(noPrototype), "{}");
	});
});

describe("ErrorText.withOutput", () => {
	class Failed extends Schema.TaggedError<Failed>()("Failed", { stderr: Schema.String }) {
		override get message(): string {
			return "tool failed (exit 1)";
		}
		messageWithOutput(): string {
			return `${this.message}:\n${this.stderr}`;
		}
	}
	const failed = Failed.make({ stderr: "fatal: no remote" });

	it("is the value's messageWithOutput() when it offers one", () => {
		assert.strictEqual(ErrorText.withOutput(failed), "tool failed (exit 1):\nfatal: no remote");
		assert.strictEqual(ErrorText.describe(failed), "tool failed (exit 1)");
		assert.strictEqual(ErrorText.withOutput({ message: "m", messageWithOutput: () => "m: out" }), "m: out");
	});

	it("falls back to describe for a value without one", () => {
		for (const value of ["thrown", 3, undefined, { code: 7 }, new Error("boom", { cause: new Error("inner") })]) {
			assert.strictEqual(ErrorText.withOutput(value), ErrorText.describe(value));
		}
	});

	it("ignores a method that throws, is not a function, or answers no string", () => {
		const throwing = {
			message: "m",
			messageWithOutput: () => {
				throw new Error("no");
			},
		};
		assert.strictEqual(ErrorText.withOutput(throwing), "m");
		assert.strictEqual(ErrorText.withOutput({ message: "m", messageWithOutput: "text" }), "m");
		assert.strictEqual(ErrorText.withOutput({ message: "m", messageWithOutput: () => 7 }), "m");
		const throwingGetter = Object.defineProperty({ message: "m" }, "messageWithOutput", {
			get() {
				throw new Error("no");
			},
		});
		assert.strictEqual(ErrorText.withOutput(throwingGetter), "m");
	});

	it("reads each failure and defect inside a Cause or an Exit with its output", () => {
		const cause = Cause.combine(Cause.fail(failed), Cause.die(new Error("outer", { cause: new Error("inner") })));
		assert.strictEqual(ErrorText.withOutput(cause), "tool failed (exit 1):\nfatal: no remote; outer: inner");
		assert.strictEqual(ErrorText.describe(cause), "tool failed (exit 1); outer: inner");
		assert.strictEqual(ErrorText.withOutput(Exit.fail(failed)), "tool failed (exit 1):\nfatal: no remote");
		assert.strictEqual(
			ErrorText.withOutput(Exit.succeed(failed)),
			"succeeded: tool failed (exit 1):\nfatal: no remote",
		);
	});
});
