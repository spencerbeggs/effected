import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { Cause, Context, Effect, Exit, Layer, Option, Tracer } from "effect";
import { assert, describe, it } from "vitest";

/**
 * One rule keeps live values out of the exit a span ends with, and it is written twice: `TelemetryRedaction.withoutValues`
 * in `packages/kit/src/TelemetryRedaction.ts`, and `withoutSpanValues` in
 * `packages/github-actions/src/internal/spanResults.ts`, because `github-actions` takes no edge to `@effected/kit`.
 *
 * The two share no text (the kit's is its redactor with a default, the copy is the default alone), so they are compared
 * by what they do: each wraps the same recording tracer, each ends the same table of exits, and what the recording
 * tracer received must be the same. A form of exit one of them starts to treat differently belongs in `EXITS`.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

type Guard = <ROut, E, RIn>(layer: Layer.Layer<ROut, E, RIn>) => Layer.Layer<ROut, E, RIn>;

/** A package's source module, loaded by path: the root program lists no package source (TS6307). */
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(join(ROOT, file)).href)) as T;

const { TelemetryRedaction } = await load<{
	readonly TelemetryRedaction: {
		readonly withoutValues: Guard;
		readonly tracer: (inner: Tracer.Tracer) => Tracer.Tracer;
	};
}>("packages/kit/src/TelemetryRedaction.ts");
const { withoutSpanValues } = await load<{ readonly withoutSpanValues: Guard }>(
	"packages/github-actions/src/internal/spanResults.ts",
);

const SECRET = "s3cret-token";

/** An error whose fields and `reason` hold more than its text. */
class Coded extends Error {
	readonly request = { headers: { authorization: SECRET } };
	readonly reason = { _tag: "Inner", token: SECRET };
}

const coded = new Coded("coded", { cause: new TypeError("inner", { cause: "root" }) });

const EXITS: Readonly<Record<string, Exit.Exit<unknown, unknown>>> = {
	"a value": Exit.succeed({ token: SECRET }),
	"no value": Exit.void,
	"an error with fields, a reason and a cause": Exit.fail(coded),
	"a defect": Exit.die(coded),
	"a message of two lines": Exit.fail(new Error("two\nlines")),
	"a stack with a flattened header": Exit.fail(
		Object.assign(new Error("a\nb"), { stack: "Error: a b\n    at flat (x.ts:1:1)" }),
	),
	"a stack with no header": Exit.fail(Object.assign(new Error("m"), { stack: "    at only (x.ts:1:1)" })),
	"an empty message": Exit.fail(new Error("")),
	"a plain object": Exit.fail({ name: "Plain", message: "plain", extra: SECRET }),
	"a reason with no string tag": Exit.fail({ message: "m", reason: { _tag: 1 } }),
	"a string": Exit.fail("text"),
	undefined: Exit.fail(undefined),
	"a getter that throws": Exit.fail({
		get message(): string {
			throw new Error("getter");
		},
	}),
	"an interruption": Exit.interrupt(7),
	"an empty cause": Exit.failCause(Cause.fromReasons([])),
	"an interruption between two errors": Exit.failCause(
		Cause.fromReasons([Cause.makeFailReason(coded), Cause.makeInterruptReason(7), Cause.makeDieReason("defect")]),
	),
};

/** An exit as plain data: how it ended, and each reason with the own fields of its error. */
const plain = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isSuccess(exit)
		? { success: exit.value }
		: exit.cause.reasons.map((reason) =>
				Cause.isInterruptReason(reason)
					? { interrupt: reason.fiberId }
					: { [reason._tag]: Cause.isFailReason(reason) ? reason.error : reason.defect },
			);

/** What a recording tracer receives for `exit`, once `guard` has wrapped the layer that installs it. */
const received = (guard: Guard, exit: Exit.Exit<unknown, unknown>, wrap = (tracer: Tracer.Tracer) => tracer) =>
	Effect.gen(function* () {
		const ends: Array<{ readonly endTime: bigint; readonly exit: Exit.Exit<unknown, unknown> }> = [];
		const recording = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				span.end = (endTime, exit) => {
					ends.push({ endTime, exit });
				};
				return span;
			},
		});
		const context = yield* Layer.build(guard(Layer.succeed(Tracer.Tracer, wrap(recording))));
		const tracer = Context.get(context, Tracer.Tracer);
		const span = tracer.span({
			name: "test",
			parent: Option.none(),
			annotations: Context.empty(),
			links: [],
			startTime: 0n,
			kind: "internal",
			root: true,
			sampled: true,
		});
		span.end(5n, exit);
		return ends;
	}).pipe(Effect.scoped, Effect.runSync);

describe("the span-exit rule's two copies", () => {
	for (const [name, exit] of Object.entries(EXITS)) {
		it(`hand a tracer the same for ${name}`, () => {
			const kit = received(TelemetryRedaction.withoutValues, exit);
			const actions = received(withoutSpanValues, exit);
			assert.lengthOf(kit, 1);
			assert.strictEqual(kit[0]?.endTime, 5n);
			assert.deepStrictEqual(plain(actions[0]?.exit ?? Exit.void), plain(kit[0]?.exit ?? Exit.void));
			assert.strictEqual(actions.length, kit.length);
			assert.strictEqual(actions[0]?.endTime, kit[0]?.endTime);
			assert.notInclude(inspect(plain(actions[0]?.exit ?? Exit.void), { depth: null, showHidden: true }), SECRET);
		});
	}

	it("both leave a tracer the kit already redacts alone", () => {
		const exit = EXITS["an error with fields, a reason and a cause"] as Exit.Exit<unknown, unknown>;
		const alone = received((layer) => layer, exit, TelemetryRedaction.tracer);
		for (const guard of [TelemetryRedaction.withoutValues, withoutSpanValues] as const) {
			assert.deepStrictEqual(
				plain(received(guard, exit, TelemetryRedaction.tracer)[0]?.exit ?? Exit.void),
				plain(alone[0]?.exit ?? Exit.void),
			);
		}
	});

	it("both leave a layer that installs no tracer without one", () => {
		for (const guard of [TelemetryRedaction.withoutValues, withoutSpanValues] as const) {
			const context = Effect.runSync(Effect.scoped(Layer.build(guard(Layer.empty))));
			assert.isFalse((context as Context.Context<never>).mapUnsafe.has(Tracer.Tracer.key));
		}
	});
});
