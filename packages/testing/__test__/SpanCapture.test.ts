import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Deferred, Effect, Exit, Fiber, Latch, Option, Result, Tracer } from "effect";
import type { CapturedSpan } from "../src/SpanCapture.js";
import { SpanCapture } from "../src/SpanCapture.js";

describe("SpanCapture.run", () => {
	it.effect("records a nested pair in start order with the parent's name", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.run(
				Effect.succeed(1).pipe(Effect.withSpan("inner"), Effect.withSpan("outer")),
			);
			assert.deepStrictEqual(exit, Exit.succeed(1));
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.parent, span.outcome]),
				[
					["outer", Option.none(), "success"],
					["inner", Option.some("outer"), "success"],
				],
			);
		}),
	);

	it.effect("reads an external parent as no parent", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.void.pipe(Effect.withSpan("child", { parent: Tracer.externalSpan({ spanId: "s", traceId: "t" }) })),
			);
			assert.deepStrictEqual(spans[0]?.parent, Option.none());
		}),
	);

	it.effect("records a span's kind: internal by default, and the kind it was started with", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.void.pipe(
					Effect.withSpan("plain"),
					Effect.withSpan("answered", { kind: "server" }),
					Effect.withSpan("called", { kind: "client" }),
				),
			);
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.kind]),
				[
					["called", "client"],
					["answered", "server"],
					["plain", "internal"],
				],
			);
		}),
	);

	it.effect("records attributes from the span's options and from an annotation", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.annotateCurrentSpan("late", 1).pipe(Effect.withSpan("annotated", { attributes: { early: "yes" } })),
			);
			assert.deepStrictEqual(
				[...(spans[0]?.attributes ?? [])],
				[
					["early", "yes"],
					["late", 1],
				],
			);
		}),
	);

	it.effect("tells a failure, a defect and an interrupt apart", () =>
		Effect.gen(function* () {
			const outcomeOf = (effect: Effect.Effect<unknown, unknown>) =>
				SpanCapture.run(effect.pipe(Effect.withSpan("s"))).pipe(Effect.map(({ spans }) => spans[0]?.outcome));
			assert.strictEqual(yield* outcomeOf(Effect.void), "success");
			assert.strictEqual(yield* outcomeOf(Effect.fail("boom")), "failure");
			assert.strictEqual(yield* outcomeOf(Effect.die("boom")), "defect");
			assert.strictEqual(yield* outcomeOf(Effect.interrupt), "interrupt");
		}),
	);

	it.effect("returns the effect's own exit and never fails", () =>
		Effect.gen(function* () {
			const failed = yield* SpanCapture.run(Effect.fail("boom"));
			assert.deepStrictEqual(failed.exit, Exit.fail("boom"));
			const died = yield* SpanCapture.run(Effect.die("defect"));
			assert.deepStrictEqual(died.exit, Exit.die("defect"));
		}),
	);

	it.effect("records a span nothing ended as unended", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(Effect.makeSpan("left-open"));
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.outcome]),
				[["left-open", "unended"]],
			);
		}),
	);

	it.effect("reports sampled as core decided it for the minimum trace level", () =>
		Effect.gen(function* () {
			const program = Effect.void.pipe(Effect.withSpan("debug", { level: "Debug" }));
			const byDefault = yield* SpanCapture.run(program);
			assert.isTrue(byDefault.spans[0]?.sampled);
			const filtered = yield* SpanCapture.run(program.pipe(Effect.provideService(Tracer.MinimumTraceLevel, "Info")));
			assert.isFalse(filtered.spans[0]?.sampled);
			assert.strictEqual(filtered.spans[0]?.outcome, "success", "an unsampled span is still captured");
		}),
	);

	it.effect("two runs in one test capture separately", () =>
		Effect.gen(function* () {
			const first = yield* SpanCapture.run(Effect.void.pipe(Effect.withSpan("first")));
			const second = yield* SpanCapture.run(Effect.void.pipe(Effect.withSpan("second")));
			assert.deepStrictEqual(
				first.spans.map((span) => span.name),
				["first"],
			);
			assert.deepStrictEqual(
				second.spans.map((span) => span.name),
				["second"],
			);
		}),
	);
});

describe("SpanCapture.layer", () => {
	it.effect("installs the tracer and reads the spans through the service", () =>
		Effect.gen(function* () {
			const capture = yield* SpanCapture;
			assert.deepStrictEqual(yield* capture.spans, []);
			yield* Effect.fail("boom").pipe(Effect.withSpan("inner"), Effect.withSpan("outer"), Effect.exit);
			assert.deepStrictEqual(
				(yield* capture.spans).map((span) => [span.name, span.parent, span.outcome]),
				[
					["outer", Option.none(), "failure"],
					["inner", Option.some("outer"), "failure"],
				],
			);
		}).pipe(Effect.provide(SpanCapture.layer)),
	);

	it.effect("find answers the first span of a name, and none for a name never started", () =>
		Effect.gen(function* () {
			const capture = yield* SpanCapture;
			yield* Effect.void.pipe(Effect.withSpan("twice", { attributes: { n: 1 } }));
			yield* Effect.void.pipe(Effect.withSpan("twice", { attributes: { n: 2 } }));
			const found = yield* capture.find("twice");
			assert.deepStrictEqual(
				Option.map(found, (span) => span.attributes.get("n")),
				Option.some(1),
			);
			assert.deepStrictEqual(yield* capture.find("absent"), Option.none());
		}).pipe(Effect.provide(SpanCapture.layer)),
	);

	it.effect("a span still open reads unended, with its attributes so far, then its outcome once it ends", () =>
		Effect.gen(function* () {
			const capture = yield* SpanCapture;
			const entered = yield* Latch.make();
			const release = yield* Latch.make();
			const fiber = yield* Effect.annotateCurrentSpan("k", "v").pipe(
				Effect.andThen(entered.open),
				Effect.andThen(release.await),
				Effect.withSpan("open"),
				Effect.forkChild,
			);
			yield* entered.await;
			const during = yield* capture.find("open");
			assert.deepStrictEqual(
				Option.map(during, (span) => [span.outcome, span.attributes.get("k")]),
				Option.some(["unended", "v"]),
			);
			yield* Fiber.interrupt(fiber);
			const after = yield* capture.find("open");
			assert.deepStrictEqual(
				Option.map(after, (span) => span.outcome),
				Option.some("interrupt"),
			);
		}).pipe(Effect.provide(SpanCapture.layer)),
	);

	it.effect("each provide captures on its own", () =>
		Effect.gen(function* () {
			const names = Effect.gen(function* () {
				const capture = yield* SpanCapture;
				return (yield* capture.spans).map((span) => span.name);
			});
			const first = yield* Effect.void.pipe(
				Effect.withSpan("first"),
				Effect.andThen(names),
				Effect.provide(SpanCapture.layer),
			);
			const second = yield* Effect.void.pipe(
				Effect.withSpan("second"),
				Effect.andThen(names),
				Effect.provide(SpanCapture.layer),
			);
			assert.deepStrictEqual(first, ["first"]);
			assert.deepStrictEqual(second, ["second"]);
		}),
	);
});

describe("SpanCapture.ancestors", () => {
	const named = (spans: ReadonlyArray<CapturedSpan>, name: string): CapturedSpan => {
		const found = spans.filter((span) => span.name === name);
		assert.strictEqual(found.length, 1, name);
		return found[0] as CapturedSpan;
	};

	it.effect("answers the captured ancestors, nearest first and root last", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.void.pipe(Effect.withSpan("leaf"), Effect.withSpan("middle"), Effect.withSpan("root")),
			);
			const leaf = named(spans, "leaf");
			const chain = SpanCapture.ancestors(spans, leaf);
			assert.deepStrictEqual(
				chain.map((span) => span.name),
				["middle", "root"],
			);
			// The spans themselves, not copies: the same objects the read answered.
			assert.strictEqual(chain[0], named(spans, "middle"));
			assert.deepStrictEqual(SpanCapture.ancestorNames(spans, leaf), ["middle", "root"]);
			assert.deepStrictEqual(SpanCapture.ancestors(spans, named(spans, "root")), []);
		}),
	);

	it.effect("records each span's id and its parent's", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(Effect.void.pipe(Effect.withSpan("inner"), Effect.withSpan("outer")));
			const outer = named(spans, "outer");
			assert.deepStrictEqual(named(spans, "inner").parentSpanId, Option.some(outer.spanId));
			assert.deepStrictEqual(outer.parentSpanId, Option.none());
			assert.notStrictEqual(outer.spanId, named(spans, "inner").spanId);
		}),
	);

	it.effect("walks by id, so ancestors that share a name are each there", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.void.pipe(Effect.withSpan("leaf"), Effect.withSpan("loop"), Effect.withSpan("loop")),
			);
			assert.deepStrictEqual(SpanCapture.ancestorNames(spans, named(spans, "leaf")), ["loop", "loop"]);
		}),
	);

	it.effect("stops at the first ancestor named until, and answers it last", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.void.pipe(
					Effect.withSpan("leaf"),
					Effect.withSpan("call"),
					Effect.withSpan("session"),
					Effect.withSpan("main"),
				),
			);
			const leaf = named(spans, "leaf");
			assert.deepStrictEqual(SpanCapture.ancestorNames(spans, leaf, { until: "session" }), ["call", "session"]);
			// A name no ancestor has walks to the root.
			assert.deepStrictEqual(SpanCapture.ancestorNames(spans, leaf, { until: "absent" }), ["call", "session", "main"]);
		}),
	);

	it.effect("ends at an external parent, which it records by id alone", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.void.pipe(
					Effect.withSpan("grandchild"),
					Effect.withSpan("child", { parent: Tracer.externalSpan({ spanId: "remote", traceId: "t" }) }),
				),
			);
			const child = named(spans, "child");
			assert.deepStrictEqual(child.parent, Option.none());
			assert.deepStrictEqual(child.parentSpanId, Option.some("remote"));
			assert.deepStrictEqual(SpanCapture.ancestors(spans, child), []);
			assert.deepStrictEqual(SpanCapture.ancestorNames(spans, named(spans, "grandchild")), ["child"]);
		}),
	);

	it.effect("ends at a parent missing from the spans it is given", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.void.pipe(Effect.withSpan("leaf"), Effect.withSpan("middle"), Effect.withSpan("root")),
			);
			const withoutMiddle = spans.filter((span) => span.name !== "middle");
			assert.deepStrictEqual(SpanCapture.ancestors(withoutMiddle, named(spans, "leaf")), []);
		}),
	);

	it("ends at a span it has already passed, so a cycle cannot loop", () => {
		const span = (name: string, spanId: string, parentSpanId: string): CapturedSpan => ({
			name,
			spanId,
			parent: Option.none(),
			parentSpanId: Option.some(parentSpanId),
			kind: "internal",
			sampled: true,
			attributes: new Map(),
			outcome: "success",
			exit: Option.some(Exit.void),
			timesEnded: 1,
		});
		const a = span("a", "1", "2");
		const b = span("b", "2", "3");
		const c = span("c", "3", "2");
		assert.deepStrictEqual(SpanCapture.ancestorNames([a, b, c], a), ["b", "c"]);
		// A span that names itself as its parent has no ancestors.
		const self = span("self", "9", "9");
		assert.deepStrictEqual(SpanCapture.ancestors([self], self), []);
	});
});

describe("SpanCapture exit", () => {
	const SECRET = "s3cret-value";
	/** Everything a reader of the span's exit can find in it. */
	const printed = (span: CapturedSpan | undefined) => inspect(span?.exit, { depth: null, showHidden: true });

	it.effect("holds the value a span succeeded with and the whole cause it failed with", () =>
		Effect.gen(function* () {
			const exitOf = (effect: Effect.Effect<unknown, unknown>) =>
				SpanCapture.run(effect.pipe(Effect.withSpan("s"))).pipe(
					Effect.map(({ spans }) => Option.getOrThrow(Option.flatMap(Option.fromUndefinedOr(spans[0]), (s) => s.exit))),
				);
			assert.deepStrictEqual(yield* exitOf(Effect.succeed({ id: 1 })), Exit.succeed({ id: 1 }));
			// Core annotates a cause with the span it passed through, so the reasons are compared, not the whole exit.
			assert.deepStrictEqual(Exit.findErrorOption(yield* exitOf(Effect.fail("boom"))), Option.some("boom"));
			assert.strictEqual(Result.getOrThrow(Exit.findDefect(yield* exitOf(Effect.die("defect")))), "defect");
		}),
	);

	it.effect("tells a span that ended with a secret from one that did not, though the caller holds it in both", () =>
		Effect.gen(function* () {
			const inside = yield* SpanCapture.run(Effect.succeed({ token: SECRET }).pipe(Effect.withSpan("s")));
			const outside = yield* SpanCapture.run(
				Effect.succeed({ token: "hidden" }).pipe(Effect.withSpan("s"), Effect.as({ token: SECRET })),
			);
			assert.deepStrictEqual(inside.exit, outside.exit);
			assert.include(printed(inside.spans[0]), SECRET);
			assert.notInclude(printed(outside.spans[0]), SECRET);
			// The search above read a real exit, not an empty one.
			assert.include(printed(outside.spans[0]), "hidden");

			const failed = yield* SpanCapture.run(
				Effect.fail(Object.assign(new Error("refused"), { body: SECRET })).pipe(Effect.withSpan("s")),
			);
			assert.include(printed(failed.spans[0]), SECRET, "a field its message leaves out");
		}),
	);

	it.effect("is none while the span is open and inside its first end, and keeps the first exit", () =>
		Effect.gen(function* () {
			const seen: Array<CapturedSpan["exit"]> = [];
			const { spans } = yield* SpanCapture.run(
				Effect.gen(function* () {
					yield* Effect.makeSpan("open");
					const twice = yield* Effect.makeSpan("twice");
					twice.end(1n, Exit.succeed("first"));
					twice.end(2n, Exit.fail("late"));
				}),
				{ onEnd: (span) => seen.push(span.exit) },
			);
			assert.deepStrictEqual(seen, [Option.none(), Option.some(Exit.succeed("first"))]);
			assert.deepStrictEqual(
				spans.map((span) => span.exit),
				[Option.none(), Option.some(Exit.succeed("first"))],
			);
		}),
	);
});

describe("SpanCapture timesEnded", () => {
	it.effect("counts every end, and a span ended twice has the first outcome", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.gen(function* () {
					yield* Effect.makeSpan("open");
					yield* Effect.void.pipe(Effect.withSpan("once"));
					const twice = yield* Effect.makeSpan("twice");
					twice.end(1n, Exit.void);
					twice.end(2n, Exit.fail("late"));
				}),
			);
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.timesEnded, span.outcome]),
				[
					["open", 0, "unended"],
					["once", 1, "success"],
					["twice", 2, "success"],
				],
			);
		}),
	);
});

describe("SpanCapture onEnd", () => {
	it.effect("runs inside each end, before the end is recorded, with the span's name", () =>
		Effect.gen(function* () {
			const seen: Array<[string, number, string]> = [];
			const { spans } = yield* SpanCapture.run(Effect.void.pipe(Effect.withSpan("inner"), Effect.withSpan("outer")), {
				onEnd: (span) => seen.push([span.name, span.timesEnded, span.outcome]),
			});
			// Inside the callback each span still reads as not yet ended; the read after the run shows the end recorded.
			assert.deepStrictEqual(seen, [
				["inner", 0, "unended"],
				["outer", 0, "unended"],
			]);
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.timesEnded, span.outcome]),
				[
					["outer", 1, "success"],
					["inner", 1, "success"],
				],
			);
		}),
	);

	it.effect("runs for every end, a second one included, which sees the first", () =>
		Effect.gen(function* () {
			const seen: Array<[string, number, string]> = [];
			yield* SpanCapture.run(
				Effect.gen(function* () {
					const twice = yield* Effect.makeSpan("twice");
					twice.end(1n, Exit.void);
					twice.end(2n, Exit.fail("late"));
				}),
				{ onEnd: (span) => seen.push([span.name, span.timesEnded, span.outcome]) },
			);
			assert.deepStrictEqual(seen, [
				["twice", 0, "unended"],
				["twice", 1, "success"],
			]);
		}),
	);

	it.effect("records the end when the callback throws, and the program dies with the error", () =>
		Effect.gen(function* () {
			const boom = new Error("boom");
			const { exit, spans } = yield* SpanCapture.run(Effect.succeed(1).pipe(Effect.withSpan("throws")), {
				onEnd: () => {
					throw boom;
				},
			});
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.timesEnded, span.outcome]),
				[["throws", 1, "success"]],
			);
			if (exit._tag !== "Failure") return assert.fail("the program did not die");
			assert.isTrue(exit.cause.reasons.some((reason) => reason._tag === "Die" && reason.defect === boom));
		}),
	);

	it.effect("an interruption landed inside a span's end ends it exactly once", () =>
		Effect.gen(function* () {
			let fiber: Fiber.Fiber<unknown, unknown> | undefined;
			const { spans } = yield* SpanCapture.run(
				Effect.gen(function* () {
					fiber = yield* Effect.forkChild(Effect.void.pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run")));
					return yield* Fiber.await(fiber);
				}),
				{ onEnd: (span) => (span.name === "Jobs.step" ? fiber?.interruptUnsafe() : undefined) },
			);
			if (fiber === undefined) return assert.fail("the run forked no fiber");
			const exit = yield* Fiber.await(fiber);
			// The control: the interruption did land, so the forked run did not succeed.
			assert.isTrue(exit._tag === "Failure" && exit.cause.reasons.some((reason) => reason._tag === "Interrupt"));
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.timesEnded, span.outcome]),
				[
					["Jobs.run", 1, "interrupt"],
					["Jobs.step", 1, "success"],
				],
			);
		}),
	);

	it.effect("runs under the layer form too", () =>
		Effect.gen(function* () {
			const seen: Array<string> = [];
			yield* Effect.gen(function* () {
				const capture = yield* SpanCapture;
				yield* Effect.void.pipe(Effect.withSpan("layered"));
				assert.deepStrictEqual(
					Option.map(yield* capture.find("layered"), (span) => span.timesEnded),
					Option.some(1),
				);
			}).pipe(Effect.provide(SpanCapture.layerWith({ onEnd: (span) => seen.push(span.name) })));
			assert.deepStrictEqual(seen, ["layered"]);
		}),
	);
});

describe("SpanCapture.runForked", () => {
	const job = Effect.succeed(1).pipe(Effect.withSpan("Jobs.step"), Effect.withSpan("Jobs.run"));

	it.effect("interrupt lands as the span ends: that end is recorded once, and the exit is the interruption", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.runForked(job, {
				onEnd: (span, interrupt) => (span.name === "Jobs.step" ? interrupt() : undefined),
			});
			assert.isTrue(Exit.hasInterrupts(exit));
			assert.deepStrictEqual(
				spans.map((span) => [span.name, span.timesEnded, span.outcome]),
				[
					["Jobs.run", 1, "interrupt"],
					["Jobs.step", 1, "success"],
				],
			);
		}),
	);

	it.effect("control: with interrupt never called it answers what run does", () =>
		Effect.gen(function* () {
			const seen: Array<string> = [];
			const { exit, spans } = yield* SpanCapture.runForked(job, { onEnd: (span) => seen.push(span.name) });
			assert.deepStrictEqual(exit, Exit.succeed(1));
			assert.deepStrictEqual(seen, ["Jobs.step", "Jobs.run"]);
			assert.deepStrictEqual(
				spans.map((span) => span.outcome),
				["success", "success"],
			);
			const failed = yield* SpanCapture.runForked(Effect.fail("boom"), { onEnd: () => undefined });
			assert.deepStrictEqual(failed.exit, Exit.fail("boom"));
		}),
	);

	it.effect("the exit is read after the interrupted fiber's finalizers", () =>
		Effect.gen(function* () {
			let released = false;
			const slow = Effect.andThen(
				Effect.yieldNow,
				Effect.sync(() => {
					released = true;
				}),
			);
			const { spans } = yield* SpanCapture.runForked(
				job.pipe(Effect.ensuring(slow.pipe(Effect.withSpan("Jobs.release")))),
				{ onEnd: (span, interrupt) => (span.name === "Jobs.step" ? interrupt() : undefined) },
			);
			assert.isTrue(released);
			assert.strictEqual(spans.find((span) => span.name === "Jobs.release")?.outcome, "success");
		}),
	);

	it.effect("interrupting the caller interrupts the forked effect", () =>
		Effect.gen(function* () {
			let interrupted = false;
			const started = yield* Deferred.make<void>();
			const caller = yield* Effect.forkChild(
				SpanCapture.runForked(
					Deferred.succeed(started, undefined).pipe(
						Effect.andThen(Effect.never),
						Effect.onInterrupt(() =>
							Effect.sync(() => {
								interrupted = true;
							}),
						),
					),
					{ onEnd: () => undefined },
				),
			);
			yield* Deferred.await(started);
			yield* Fiber.interrupt(caller);
			assert.isTrue(interrupted);
		}),
	);
});
