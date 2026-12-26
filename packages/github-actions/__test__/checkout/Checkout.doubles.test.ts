// The `Checkout` doubles: `layerTest` dies naming what was not stubbed, and
// `recording` journals every call and answers with one fixed answer.

import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Redacted } from "effect";
import type { CheckoutOptions } from "../../src/Checkout.js";
import { Checkout } from "../../src/Checkout.js";
import { CheckoutRefNotFoundError } from "../../src/CheckoutError.js";
import { CheckoutResult } from "../../src/CheckoutResult.js";

const options = (over: Partial<CheckoutOptions> = {}): CheckoutOptions => ({
	auth: { _tag: "Token", token: Redacted.make("t") },
	...over,
});

const checkout = (o: CheckoutOptions) => Effect.scoped(Checkout.use((service) => service.checkout(o)));
const cleanup = (o?: { readonly stateKey?: string }) => Checkout.use((service) => service.cleanup(o));

/** The defect's message, for an exit that died. */
const defectMessage = <A, E>(exit: Exit.Exit<A, E>): string => {
	assert.isTrue(Exit.isFailure(exit), "expected the call to die");
	const squashed = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
	return squashed instanceof Error ? squashed.message : String(squashed);
};

describe("Checkout.layerTest", () => {
	for (const member of ["checkout", "cleanup"] as const) {
		it.effect(`dies naming an unstubbed ${member}`, () =>
			Effect.gen(function* () {
				const call = member === "checkout" ? checkout(options()) : cleanup();
				const exit = yield* Effect.exit(call.pipe(Effect.provide(Checkout.layerTest())));
				assert.isTrue(Exit.hasDies(exit), "an unstubbed member dies, it does not fail");
				assert.include(defectMessage(exit), `Checkout.makeTest: ${member}() was called but not stubbed`);
			}),
		);
	}

	it.effect("answers through an override and still dies on the other member", () =>
		Effect.gen(function* () {
			const answer = new CheckoutResult({
				ref: "refs/heads/main",
				commit: "a".repeat(40),
				path: "/w/repo",
				repository: { owner: "o", name: "r" },
			});
			const layer = Checkout.layerTest({ checkout: () => Effect.succeed(answer) });
			assert.strictEqual(yield* checkout(options()).pipe(Effect.provide(layer)), answer);
			const exit = yield* Effect.exit(cleanup().pipe(Effect.provide(layer)));
			assert.include(defectMessage(exit), "cleanup()");
		}),
	);
});

describe("Checkout.recording", () => {
	it.effect("journals each checkout's options in call order and answers the supplied result", () =>
		Effect.gen(function* () {
			const answer = new CheckoutResult({
				ref: "refs/heads/main",
				commit: "b".repeat(40),
				path: "/w/repo",
				repository: { owner: "o", name: "r" },
			});
			const recorder = Checkout.recording(answer);
			const first = options({ path: "one" });
			const second = options({ path: "two", ref: { _tag: "Default" } });
			const results = yield* Effect.all([checkout(first), checkout(second)]).pipe(Effect.provide(recorder.layer));
			assert.deepStrictEqual(results, [answer, answer]);
			assert.deepStrictEqual(recorder.checkouts(), [first, second]);
			assert.deepStrictEqual(recorder.cleanups(), []);
		}),
	);

	it.effect("fails with the supplied error, still journalling the call", () =>
		Effect.gen(function* () {
			const recorder = Checkout.recording(new CheckoutRefNotFoundError({ ref: "refs/heads/gone" }));
			const error = yield* Effect.flip(checkout(options({ path: "x" }))).pipe(Effect.provide(recorder.layer));
			assert.instanceOf(error, CheckoutRefNotFoundError);
			assert.strictEqual(error._tag === "CheckoutRefNotFoundError" ? error.ref : "", "refs/heads/gone");
			assert.lengthOf(recorder.checkouts(), 1);
		}),
	);

	it.effect("answers a placeholder derived from the options with no answer", () =>
		Effect.gen(function* () {
			const recorder = Checkout.recording();
			const [named, bare] = yield* Effect.all([
				checkout(options({ path: "repo", repository: { owner: "own", name: "thing" } })),
				checkout(options()),
			]).pipe(Effect.provide(recorder.layer));
			assert.deepStrictEqual(
				named,
				new CheckoutResult({
					ref: "",
					commit: "0".repeat(40),
					path: "repo",
					repository: { owner: "own", name: "thing" },
				}),
			);
			assert.deepStrictEqual(
				bare,
				new CheckoutResult({
					ref: "",
					commit: "0".repeat(40),
					path: ".",
					repository: { owner: "acme", name: "example" },
				}),
			);
		}),
	);

	it.effect("journals cleanup calls and succeeds", () =>
		Effect.gen(function* () {
			const recorder = Checkout.recording();
			yield* Effect.all([cleanup(), cleanup({ stateKey: "other" })]).pipe(Effect.provide(recorder.layer));
			assert.deepStrictEqual(recorder.cleanups(), [{}, { stateKey: "other" }]);
			assert.deepStrictEqual(recorder.checkouts(), []);
		}),
	);

	it.effect("gives each call its own journal, and returns copies", () =>
		Effect.gen(function* () {
			const a = Checkout.recording();
			const b = Checkout.recording();
			yield* checkout(options({ path: "a" })).pipe(Effect.provide(a.layer));
			yield* cleanup().pipe(Effect.provide(a.layer));
			assert.lengthOf(a.checkouts(), 1);
			assert.lengthOf(a.cleanups(), 1);
			assert.deepStrictEqual(b.checkouts(), []);
			assert.deepStrictEqual(b.cleanups(), []);
			const snapshot = a.checkouts() as Array<CheckoutOptions>;
			snapshot.length = 0;
			const cleanups = a.cleanups() as Array<{ readonly stateKey?: string }>;
			cleanups.length = 0;
			assert.lengthOf(a.checkouts(), 1);
			assert.lengthOf(a.cleanups(), 1);
		}),
	);
});
