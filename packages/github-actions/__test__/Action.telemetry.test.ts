import { assert, describe, it } from "@effect/vitest";
import { Effect, Exit, Layer, Logger, Schema, Tracer } from "effect";
import { afterEach, vi } from "vitest";
import { Action } from "../src/index.js";

class Boom extends Schema.TaggedError<Boom>()("Boom", { detail: Schema.String }) {
	override get message(): string {
		return `it went wrong: ${this.detail}`;
	}
}

afterEach(() => {
	vi.unstubAllEnvs();
});

/** One span the capturing tracer saw end. */
interface Ended {
	readonly name: string;
	readonly sampled: boolean;
	readonly failed: boolean;
}

/**
 * A telemetry layer as an action would write one: a tracer, and a finalizer standing in for an exporter's flush. It
 * records how many spans had ended, and what the workflow log and the exit code looked like, when it ran.
 */
const telemetryDouble = (events: Array<string>, options: { readonly dyingFinalizer?: boolean } = {}) => {
	const spans: Array<Ended> = [];
	const flushes: Array<{ readonly ended: number; readonly exitCode: typeof process.exitCode }> = [];
	const tracer = Tracer.make({
		span: (spanOptions) => {
			const span = new Tracer.NativeSpan(spanOptions);
			const end = span.end.bind(span);
			span.end = (endTime, exit) => {
				end(endTime, exit);
				spans.push({ name: span.name, sampled: span.sampled, failed: exit._tag === "Failure" });
				events.push(`span ended: ${span.name}`);
			};
			return span;
		},
	});
	const layer = Layer.mergeAll(
		Layer.succeed(Tracer.Tracer, tracer),
		Layer.effectDiscard(
			Effect.addFinalizer(() =>
				Effect.suspend(() => {
					flushes.push({ ended: spans.length, exitCode: process.exitCode });
					events.push("telemetry flushed");
					return options.dyingFinalizer === true ? Effect.die(new Error("flush failed")) : Effect.void;
				}),
			),
		),
	);
	return { layer, spans, flushes };
};

/**
 * Run `Action.run` with `console.log` captured into `events` (shared with the telemetry double so the order of the
 * workflow log and the flush is observable), and `process.exitCode` restored afterwards.
 */
const run = async <T extends object>(
	body: (events: Array<string>) => Promise<T>,
): Promise<T & { events: Array<string>; exitCode: typeof process.exitCode }> => {
	const events: Array<string> = [];
	const spy = vi.spyOn(console, "log").mockImplementation((...parts: ReadonlyArray<unknown>) => {
		events.push(parts.map(String).join(" "));
	});
	const previous = process.exitCode;
	vi.stubEnv("GITHUB_REPOSITORY", "acme/example");
	vi.stubEnv("RUNNER_DEBUG", undefined);
	process.exitCode = undefined;
	try {
		const result = await body(events);
		return { ...result, events, exitCode: process.exitCode };
	} finally {
		spy.mockRestore();
		process.exitCode = previous;
	}
};

const leveled = Effect.void.pipe(
	Effect.withSpan("app.detail", { level: "Debug" }),
	Effect.andThen(Effect.void.pipe(Effect.withSpan("app.step", { level: "Info" }))),
);

describe("Action.run telemetry through the layer option", () => {
	it("a succeeding program's span reaches the tracer and the layer is released before the promise resolves", async () => {
		const { events, exitCode, telemetry } = await run((log) => {
			const double = telemetryDouble(log);
			return Action.run(Effect.void.pipe(Effect.withSpan("app.run")), { layer: double.layer }).then(() => ({
				// Read straight after the await: the flush already happened.
				telemetry: { spans: double.spans, flushes: double.flushes },
			}));
		});
		assert.notStrictEqual(exitCode, 1);
		assert.deepStrictEqual(telemetry.spans, [{ name: "app.run", sampled: true, failed: false }]);
		assert.deepStrictEqual(telemetry.flushes, [{ ended: 1, exitCode: undefined }]);
		assert.deepStrictEqual(events, ["span ended: app.run", "telemetry flushed"]);
	});

	it("a failing program's span is captured as failed, and the flush comes after the failure is reported", async () => {
		const { events, exitCode, telemetry } = await run((log) => {
			const double = telemetryDouble(log);
			const program = Effect.fail(new Boom({ detail: "no token" })).pipe(Effect.withSpan("app.fail"));
			return Action.run(program, { layer: double.layer }).then(() => ({
				telemetry: { spans: double.spans, flushes: double.flushes },
			}));
		});
		assert.strictEqual(exitCode, 1);
		assert.deepStrictEqual(telemetry.spans, [{ name: "app.fail", sampled: true, failed: true }]);
		// Flushed once, with the exit code already decided.
		assert.deepStrictEqual(telemetry.flushes, [{ ended: 1, exitCode: 1 }]);
		assert.lengthOf(events, 4, events.join("\n"));
		assert.strictEqual(events[0], "span ended: app.fail");
		assert.isTrue(events[1]?.startsWith("::debug::"), "the diagnostics");
		assert.strictEqual(events[2], "::error::Action failed: [Boom]: it went wrong: no token");
		assert.strictEqual(events[3], "telemetry flushed", "the layer is released after the failure is reported");
	});

	it("a layer that adds a merged logger leaves the ::warning:: rendering in place", async () => {
		const seen: Array<string> = [];
		const extra = Logger.make(({ message }) => {
			seen.push(String(Array.isArray(message) ? message.join(" ") : message));
		});
		const layer = Layer.mergeAll(telemetryDouble([]).layer, Logger.layer([extra], { mergeWithExisting: true }));
		const { events: log } = await run(async () => {
			await Action.run(Effect.logWarning("careful now"), { layer });
			return {};
		});
		assert.include(log, "::warning::careful now");
		assert.deepStrictEqual(seen, ["careful now"]);
	});

	it("a Tracer.MinimumTraceLevel set by the layer is honoured", async () => {
		const events: Array<string> = [];
		const telemetry = telemetryDouble(events);
		const layer = Layer.mergeAll(telemetry.layer, Layer.succeed(Tracer.MinimumTraceLevel, "Info"));
		await run(async () => {
			await Action.run(leveled, { layer });
			return {};
		});
		assert.deepStrictEqual(
			telemetry.spans.map(({ name, sampled }) => ({ name, sampled })),
			[
				{ name: "app.detail", sampled: false },
				{ name: "app.step", sampled: true },
			],
		);
	});

	it("a layer whose build dies is reported as an action failure and the program never runs", async () => {
		let ran = false;
		const broken = Layer.effectDiscard(Effect.die(new Boom({ detail: "collector refused" })));
		const { events: log, exitCode } = await run(async () => {
			await Action.run(
				Effect.sync(() => {
					ran = true;
				}),
				{ layer: broken },
			);
			return {};
		});
		assert.strictEqual(exitCode, 1);
		assert.isFalse(ran);
		assert.lengthOf(
			log.filter((line) => line.startsWith("::error::")),
			1,
			log.join("\n"),
		);
		assert.include(log.join("\n"), "Action failed: [defect] [Boom]: it went wrong: collector refused");
	});

	it("a layer whose build dies with a plain Error is reported as a defect too", async () => {
		const broken = Layer.effectDiscard(Effect.die(new Error("exporter unreachable")));
		const { events: log, exitCode } = await run(async () => {
			await Action.run(Effect.void, { layer: broken });
			return {};
		});
		assert.strictEqual(exitCode, 1);
		assert.include(log.join("\n"), "Action failed: [defect] [Error]: exporter unreachable");
	});

	it("a finalizer that dies does not change a successful run or a failing run's exit code", async () => {
		const ok = await run(async (events) => {
			await Action.run(Effect.void, { layer: telemetryDouble(events, { dyingFinalizer: true }).layer });
			return {};
		});
		assert.notStrictEqual(ok.exitCode, 1);
		assert.isFalse(
			ok.events.some((line) => line.startsWith("::error::")),
			ok.events.join("\n"),
		);
		const failed = await run(async (events) => {
			await Action.run(Effect.fail(new Boom({ detail: "x" })), {
				layer: telemetryDouble(events, { dyingFinalizer: true }).layer,
			});
			return {};
		});
		assert.strictEqual(failed.exitCode, 1);
		assert.lengthOf(
			failed.events.filter((line) => line.startsWith("::error::")),
			1,
			failed.events.join("\n"),
		);
	});

	it("a dying finalizer produces one ::warning:: and leaves the exit code, on a successful and a failing run", async () => {
		const ok = await run(async (events) => {
			await Action.run(Effect.void, { layer: telemetryDouble(events, { dyingFinalizer: true }).layer });
			return {};
		});
		const warnings = ok.events.filter((line) => line.startsWith("::warning::"));
		assert.lengthOf(warnings, 1, ok.events.join("\n"));
		assert.include(warnings[0], "flush failed");
		assert.notStrictEqual(ok.exitCode, 1);
		const failed = await run(async (events) => {
			await Action.run(Effect.fail(new Boom({ detail: "x" })), {
				layer: telemetryDouble(events, { dyingFinalizer: true }).layer,
			});
			return {};
		});
		assert.lengthOf(
			failed.events.filter((line) => line.startsWith("::warning::")),
			1,
			failed.events.join("\n"),
		);
		assert.strictEqual(failed.exitCode, 1);
	});

	it("a finalizer dying with a value whose toString throws still leaves a successful run green, with a fixed warning", async () => {
		const hostile = {
			toString(): string {
				throw new Error("hostile toString");
			},
		};
		const layer = Layer.effectDiscard(Effect.addFinalizer(() => Effect.die(hostile)));
		const { events, exitCode } = await run(async () => {
			await Action.run(Effect.void, { layer });
			return {};
		});
		assert.notStrictEqual(exitCode, 1);
		const warnings = events.filter((line) => line.startsWith("::warning::"));
		assert.lengthOf(warnings, 1, events.join("\n"));
		assert.include(warnings[0], "Releasing the run layer failed");
	});

	it("a finalizer that only interrupts prints no warning and leaves the exit code", async () => {
		const layer = Layer.effectDiscard(Effect.addFinalizer(() => Effect.interrupt));
		const { events, exitCode } = await run(async () => {
			await Action.run(Effect.void, { layer });
			return {};
		});
		assert.notStrictEqual(exitCode, 1);
		assert.isFalse(
			events.some((line) => line.startsWith("::warning::")),
			events.join("\n"),
		);
	});

	it("a clean finalizer produces no warning", async () => {
		const { events } = await run(async (log) => {
			await Action.run(Effect.void, { layer: telemetryDouble(log).layer });
			return {};
		});
		assert.isFalse(events.some((line) => line.startsWith("::warning::")));
	});

	it("a finalizer is handed the run's exit: success when the program succeeds, failure when it fails", async () => {
		const seen: Array<Exit.Exit<unknown, unknown>> = [];
		const layer = Layer.effectDiscard(
			Effect.addFinalizer((exit) =>
				Effect.sync(() => {
					seen.push(exit);
				}),
			),
		);
		await run(async () => {
			await Action.run(Effect.void, { layer });
			await Action.run(Effect.fail(new Boom({ detail: "x" })), { layer });
			return {};
		});
		assert.isTrue(Exit.isSuccess(seen[0] as Exit.Exit<unknown, unknown>), "success");
		assert.isTrue(Exit.isFailure(seen[1] as Exit.Exit<unknown, unknown>), "failure");
	});

	it("a program that interrupts itself hands the finalizer an interrupt, and a release interrupt is not warned about", async () => {
		const seen: Array<Exit.Exit<unknown, unknown>> = [];
		const layer = Layer.effectDiscard(
			Effect.addFinalizer((exit) =>
				Effect.sync(() => {
					seen.push(exit);
				}),
			),
		);
		const { events } = await run(async () => {
			await Action.run(Effect.interrupt, { layer });
			return {};
		});
		assert.lengthOf(seen, 1);
		assert.isTrue(Exit.isFailure(seen[0] as Exit.Exit<unknown, unknown>));
		assert.isTrue(Exit.hasInterrupts(seen[0] as Exit.Exit<unknown, unknown>));
		assert.isFalse(events.some((line) => line.startsWith("::warning::")));
	});

	it("a layer build failure closes the partly built scope with the failing exit", async () => {
		const seen: Array<Exit.Exit<unknown, unknown>> = [];
		const layer = Layer.effectDiscard(
			Effect.addFinalizer((exit) =>
				Effect.sync(() => {
					seen.push(exit);
				}),
			).pipe(Effect.andThen(Effect.die(new Error("late")))),
		);
		await run(async () => {
			await Action.run(Effect.void, { layer });
			return {};
		});
		assert.lengthOf(seen, 1);
		assert.isTrue(Exit.isFailure(seen[0] as Exit.Exit<unknown, unknown>));
	});
});
