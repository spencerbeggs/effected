import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import type { CapturedSpan } from "@effected/testing";
import { SpanCapture } from "@effected/testing";
import { Cause, Deferred, Effect, Exit, Fiber, Logger, Option, References, Schema, Tracer } from "effect";
import { TestClock } from "effect/testing";
import * as SpanSeal from "../src/SpanSeal.js";

const SECRET = "s3cret-token";
const value = { token: SECRET };

/** Everything a tracer could read from a span's exit and attributes, as text. */
const visible = (span: CapturedSpan): string =>
	inspect([span.exit, span.attributes], { depth: null, showHidden: true });

const named = (spans: ReadonlyArray<CapturedSpan>, name: string): CapturedSpan => {
	const span = spans.find((candidate) => candidate.name === name);
	if (span === undefined) return assert.fail(`no ${name} span`);
	return span;
};

/** The span ended once, as a success, with nothing in it. */
const assertSealed = (span: CapturedSpan): void => {
	assert.strictEqual(span.outcome, "success");
	assert.strictEqual(span.timesEnded, 1);
	assert.deepStrictEqual(span.exit, Option.some(Exit.void));
	assert.notInclude(visible(span), SECRET);
};

describe("SpanSeal.seal keeps the success value from the span and not from the caller", () => {
	it.effect("control: an unsealed span ends with the value", () =>
		Effect.gen(function* () {
			const site = Effect.fn("Site.bare")(function* () {
				return yield* Effect.succeed(value);
			});
			const { spans } = yield* SpanCapture.run(site());
			assert.include(visible(named(spans, "Site.bare")), SECRET);
		}),
	);

	it.effect("as the last argument of Effect.fn, over a generator body and other pipeables", () =>
		Effect.gen(function* () {
			const site = Effect.fn("Site.fn")(
				function* (id: number) {
					yield* Effect.annotateCurrentSpan("site.id", id);
					return id;
				},
				(self, id) => Effect.map(self, (seen) => ({ token: SECRET, same: seen === id })),
				SpanSeal.seal,
			);
			const { exit, spans } = yield* SpanCapture.run(site(7));
			assert.deepStrictEqual(exit, Exit.succeed({ token: SECRET, same: true }));
			assertSealed(named(spans, "Site.fn"));
			assert.strictEqual(named(spans, "Site.fn").attributes.get("site.id"), 7);
		}),
	);

	it.effect("over an Effect.fn body that returns an effect", () =>
		Effect.gen(function* () {
			const site = Effect.fn("Site.effect")(() => Effect.succeed(value), SpanSeal.seal);
			const { exit, spans } = yield* SpanCapture.run(site());
			assert.strictEqual(Exit.isSuccess(exit) && exit.value, value);
			assertSealed(named(spans, "Site.effect"));
		}),
	);

	it.effect("over a generic body, which keeps its type parameters", () =>
		Effect.gen(function* () {
			// The annotation is the test: a pipeable that lost `A` would not be assignable to it.
			const site: <A>(self: Effect.Effect<A>) => Effect.Effect<A> = Effect.fn("Site.generic")(function* <A>(
				self: Effect.Effect<A>,
			) {
				return yield* self;
			}, SpanSeal.seal);
			const { exit, spans } = yield* SpanCapture.run(site(Effect.succeed(value)));
			assert.strictEqual(Exit.isSuccess(exit) && exit.value.token, SECRET);
			assertSealed(named(spans, "Site.generic"));
		}),
	);

	it.effect("over a generic body inside the generator's effect, piped", () =>
		Effect.gen(function* () {
			const site = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
				self.pipe(SpanSeal.seal, Effect.withSpan("Site.piped"));
			const { exit, spans } = yield* SpanCapture.run(site(Effect.succeed(value)));
			assert.strictEqual(Exit.isSuccess(exit) && exit.value, value);
			assertSealed(named(spans, "Site.piped"));
		}),
	);

	it.effect("before Effect.withSpanScoped, whose span outlives the effect", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.scoped(
					Effect.succeed(value).pipe(
						SpanSeal.seal,
						Effect.withSpanScoped("Site.scoped"),
						Effect.tap(() => TestClock.adjust("1 second")),
					),
				),
			);
			assertSealed(named(spans, "Site.scoped"));
		}),
	);

	it.effect("one site at a time: a sealed span inside a bare one, and the reverse", () =>
		Effect.gen(function* () {
			const inner = Effect.succeed(value).pipe(
				SpanSeal.seal,
				Effect.withSpan("Inner.sealed"),
				Effect.withSpan("Outer.bare"),
			);
			const first = yield* SpanCapture.run(inner);
			assertSealed(named(first.spans, "Inner.sealed"));
			assert.include(visible(named(first.spans, "Outer.bare")), SECRET);

			const outer = Effect.succeed(value).pipe(
				Effect.withSpan("Inner.bare"),
				SpanSeal.seal,
				Effect.withSpan("Outer.sealed"),
			);
			const second = yield* SpanCapture.run(outer);
			assert.include(visible(named(second.spans, "Inner.bare")), SECRET);
			assertSealed(named(second.spans, "Outer.sealed"));
		}),
	);

	it.effect("each run of one site, and each fiber, seals its own span", () =>
		Effect.gen(function* () {
			const site = Effect.fn("Site.many")(function* (n: number) {
				yield* Effect.yieldNow;
				return { n, token: SECRET };
			}, SpanSeal.seal);
			const { exit, spans } = yield* SpanCapture.run(Effect.forEach([1, 2, 3], site, { concurrency: "unbounded" }));
			assert.deepStrictEqual(exit, Exit.succeed([1, 2, 3].map((n) => ({ n, token: SECRET }))));
			assert.lengthOf(spans, 3);
			for (const span of spans) assertSealed(span);
		}),
	);
});

describe("SpanSeal.seal keeps the traced function's parameters", () => {
	it.effect("a body whose parameters are all optional still takes them", () =>
		Effect.gen(function* () {
			// The calls are the test: against a pipeable of one parameter, `Effect.fn` infers this function as taking none.
			const optional = Effect.fn("Probe.optional")(
				(n?: number, ...rest: ReadonlyArray<number>) => Effect.succeed((n ?? 1) + rest.length),
				SpanSeal.seal,
			);
			assert.strictEqual(yield* optional(), 1);
			assert.strictEqual(yield* optional(2), 2);
			assert.strictEqual(yield* optional(2, 3, 4), 4);
		}),
	);
});

describe("SpanSeal.seal passes everything that is not a success", () => {
	class Refused extends Schema.TaggedError<Refused>()("Refused", { detail: Schema.String }) {}

	it.effect("a typed failure is the same error for the span and the caller", () =>
		Effect.gen(function* () {
			const refused = Refused.make({ detail: "no" });
			const { exit, spans } = yield* SpanCapture.run(refused.pipe(SpanSeal.seal, Effect.withSpan("Site.fail")));
			const span = named(spans, "Site.fail");
			assert.strictEqual(span.outcome, "failure");
			assert.strictEqual(span.timesEnded, 1);
			const inSpan = Option.getOrThrow(span.exit);
			for (const seen of [exit, inSpan]) {
				assert.strictEqual(Exit.isFailure(seen) && Option.getOrUndefined(Cause.findErrorOption(seen.cause)), refused);
			}
		}),
	);

	it.effect("a defect, and a finalizer that dies beside a failure, keep their whole cause", () =>
		Effect.gen(function* () {
			const boom = new Error("boom");
			const died = yield* SpanCapture.run(Effect.die(boom).pipe(SpanSeal.seal, Effect.withSpan("Site.die")));
			assert.strictEqual(named(died.spans, "Site.die").outcome, "defect");

			for (const body of [Effect.succeed(value), Effect.fail("first")]) {
				const both = yield* SpanCapture.run(
					body.pipe(Effect.ensuring(Effect.die(boom)), SpanSeal.seal, Effect.withSpan("Site.finalizer")),
				);
				const span = named(both.spans, "Site.finalizer");
				assert.strictEqual(span.timesEnded, 1);
				const inSpan = Option.getOrThrow(span.exit);
				if (!Exit.isFailure(both.exit) || !Exit.isFailure(inSpan)) return assert.fail("expected two failures");
				assert.isTrue(Cause.hasDies(inSpan.cause));
				assert.deepStrictEqual(
					inSpan.cause.reasons.map((reason) => reason._tag),
					both.exit.cause.reasons.map((reason) => reason._tag),
				);
				assert.notInclude(visible(span), SECRET);
			}
		}),
	);

	it.effect("an interruption ends the span interrupted, once, when the effect stops", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.gen(function* () {
					const started = yield* Deferred.make<void>();
					const fiber = yield* Effect.forkChild(
						Deferred.succeed(started, undefined).pipe(
							Effect.andThen(Effect.never),
							SpanSeal.seal,
							Effect.withSpan("Site.interrupt"),
						),
					);
					yield* Deferred.await(started);
					yield* Fiber.interrupt(fiber);
				}),
			);
			const span = named(spans, "Site.interrupt");
			assert.strictEqual(span.outcome, "interrupt");
			assert.strictEqual(span.timesEnded, 1);
		}),
	);

	it.effect("an interruption that lands as the span ends still leaves it sealed and ended once", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.runForked(
				Effect.succeed(value).pipe(SpanSeal.seal, Effect.withSpan("Site.late"), Effect.andThen(Effect.yieldNow)),
				{ onEnd: (span, interrupt) => (span.name === "Site.late" ? interrupt() : undefined) },
			);
			assert.isTrue(Exit.hasInterrupts(exit));
			assertSealed(named(spans, "Site.late"));
		}),
	);
});

describe("SpanSeal.seal in Effect.useSpan", () => {
	it.effect("seals the span where the site provides it as the parent", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.run(
				Effect.useSpan("Site.used", (span) =>
					Effect.succeed(value).pipe(SpanSeal.seal, Effect.provideService(Tracer.ParentSpan, span)),
				),
			);
			assert.deepStrictEqual(exit, Exit.succeed(value));
			assertSealed(named(spans, "Site.used"));
		}),
	);
});

describe("SpanSeal.seal never ends a span", () => {
	// Each site here opened no span of its own, so the span in reach is its caller's.
	const bare = Effect.fn(function* () {
		return yield* Effect.succeed(value);
	}, SpanSeal.seal);
	const sites: ReadonlyArray<readonly [string, Effect.Effect<{ readonly token: string }>]> = [
		["a bare Effect.fn body", bare()],
		["an effect with no span", Effect.succeed(value).pipe(SpanSeal.seal)],
		["a useSpan body", Effect.useSpan("Site.used", () => Effect.succeed(value).pipe(SpanSeal.seal))],
	];

	for (const [name, site] of sites) {
		it.effect(`${name} leaves the enclosing span open: later work, attributes and failures still land in it`, () =>
			Effect.gen(function* () {
				const { spans } = yield* SpanCapture.run(
					Effect.gen(function* () {
						assert.strictEqual(yield* site, value);
						const open = yield* Effect.currentSpan;
						assert.strictEqual(open.status._tag, "Started");
						yield* Effect.annotateCurrentSpan("after", true);
						return yield* Effect.fail("late");
					}).pipe(Effect.withSpan("Caller")),
				);
				const caller = named(spans, "Caller");
				assert.strictEqual(caller.outcome, "failure");
				assert.strictEqual(caller.timesEnded, 1);
				assert.isTrue(caller.attributes.get("after"));
			}),
		);
	}

	it.effect("work after the seal, inside the span, is recorded whole", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.succeed(value).pipe(
					SpanSeal.seal,
					Effect.tap(() => Effect.annotateCurrentSpan("late", 1)),
					Effect.andThen(Effect.fail("after the seal")),
					Effect.withSpan("Site.after"),
				),
			);
			const span = named(spans, "Site.after");
			assert.strictEqual(span.outcome, "failure");
			assert.strictEqual(span.attributes.get("late"), 1);
		}),
	);

	it.effect("the span ends at the time its opener ends it", () =>
		Effect.gen(function* () {
			const ends: Array<bigint> = [];
			const tracer = Tracer.make({
				span: (options) => {
					const span = new Tracer.NativeSpan(options);
					const end = span.end;
					span.end = (time, exit) => {
						ends.push(time - options.startTime);
						end.call(span, time, exit);
					};
					return span;
				},
			});
			yield* TestClock.adjust("2 seconds").pipe(
				SpanSeal.seal,
				Effect.andThen(TestClock.adjust("3 seconds")),
				Effect.withSpan("Site.timed"),
				Effect.withTracer(tracer),
			);
			assert.deepStrictEqual(ends, [5_000_000_000n]);
		}),
	);

	it.effect("a tracer whose span keeps no ended status is ended once, with no value", () =>
		Effect.gen(function* () {
			const received: Array<Exit.Exit<unknown, unknown>> = [];
			const tracer = Tracer.make({
				span: (options) => {
					const span = new Tracer.NativeSpan(options);
					span.end = (_, exit) => {
						received.push(exit);
					};
					return span;
				},
			});
			yield* Effect.succeed(value).pipe(SpanSeal.seal, Effect.withSpan("Site.statusless"), Effect.withTracer(tracer));
			assert.deepStrictEqual(received, [Exit.void]);
		}),
	);

	it.effect("sealed many times over, a span keeps one replacement of its end", () =>
		Effect.gen(function* () {
			const seen = new Set<unknown>();
			const { spans } = yield* SpanCapture.run(
				Effect.gen(function* () {
					const span = yield* Effect.currentSpan;
					for (let i = 0; i < 100; i++) {
						yield* Effect.succeed(value).pipe(SpanSeal.seal);
						seen.add(span.end);
					}
					return value;
				}).pipe(Effect.withSpan("Site.loop")),
			);
			assert.strictEqual(seen.size, 1);
			assertSealed(named(spans, "Site.loop"));
		}),
	);
});

describe("SpanSeal.seal with no span to seal", () => {
	it.effect("answers the value with no span, with tracing disabled and under an external parent", () =>
		Effect.gen(function* () {
			const sealed = Effect.succeed(value).pipe(SpanSeal.seal);
			const external = Tracer.externalSpan({ spanId: "0123456789abcdef", traceId: "0123456789abcdef0123456789abcdef" });
			for (const program of [
				sealed,
				sealed.pipe(Effect.withSpan("Site.off"), Effect.withTracerEnabled(false)),
				sealed.pipe(Effect.withParentSpan(external)),
			]) {
				const { exit, spans } = yield* SpanCapture.run(program);
				assert.strictEqual(Exit.isSuccess(exit) && exit.value, value);
				assert.lengthOf(spans, 0);
			}
		}),
	);

	it.effect("a span disabled inside a live one leaves the live one alone", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.succeed(value).pipe(
					SpanSeal.seal,
					Effect.withSpan("Site.off"),
					Effect.withTracerEnabled(false),
					Effect.withSpan("Caller"),
				),
			);
			assert.deepStrictEqual(
				spans.map((span) => span.name),
				["Caller"],
			);
			assert.include(visible(named(spans, "Caller")), SECRET);
		}),
	);

	it.effect("a span that refuses a new end does not fail the effect, and says so once for its kind", () =>
		Effect.gen(function* () {
			class Refusing extends Tracer.NativeSpan {}
			class Keeping extends Tracer.NativeSpan {}
			const tracerOf = (make: (options: ConstructorParameters<typeof Tracer.NativeSpan>[0]) => Tracer.Span) =>
				Tracer.make({ span: make });
			const frozen = tracerOf((options) => {
				const span = new Refusing(options);
				Object.defineProperty(span, "end", { value: () => undefined, writable: false });
				return span;
			});
			// An accessor that accepts the write and keeps the old method.
			const keeping = tracerOf((options) => {
				const span = new Keeping(options);
				const end = span.end;
				Object.defineProperty(span, "end", { get: () => end, set: () => undefined });
				return span;
			});
			const logged: Array<{ readonly message: unknown; readonly level: string; readonly span: unknown }> = [];
			const logger = Logger.make<unknown, void>((options) => {
				logged.push({
					message: options.message,
					level: options.logLevel,
					span: options.fiber.getRef(References.CurrentLogAnnotations)["effected.telemetry.span"],
				});
			});
			const run = (name: string, tracer: Tracer.Tracer) =>
				Effect.succeed(value).pipe(SpanSeal.seal, Effect.withSpan(name), Effect.withTracer(tracer));
			const seen = yield* Effect.all([
				run("Site.frozen", frozen),
				run("Site.frozen.again", frozen),
				run("Site.keeping", keeping),
			]).pipe(Effect.provide(Logger.layer([logger])));
			assert.deepStrictEqual(seen, [value, value, value]);
			assert.deepStrictEqual(
				logged.map((entry) => [entry.level, entry.span]),
				[
					["Warn", "Site.frozen"],
					["Warn", "Site.keeping"],
				],
			);
			assert.notInclude(inspect(logged, { depth: null }), SECRET);
		}),
	);
});
