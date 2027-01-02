import { assert, describe, it } from "@effect/vitest";
import { Deferred, Duration, Effect, Exit, Fiber, Layer, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import * as CheckRun from "../src/CheckRun.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as Repo from "../src/Repo.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import { REPO } from "./harness.js";

// How long the bracket waits for GitHub to answer its concluding write. Nothing
// here moves but `TestClock`, so a bracket that is still waiting has not ended.

const RUN = {
	id: 11,
	name: "build",
	status: "in_progress",
	conclusion: null,
	html_url: "https://x/11",
	head_sha: "sha",
};

/** GitHub, with `onConclude` run before the PATCH is answered and `onCreate` before the POST is. */
const gitHub = (
	onConclude: Effect.Effect<unknown>,
	options: { readonly onCreate?: Effect.Effect<unknown>; readonly retry?: RetryPolicy.RetryPolicy } = {},
) => {
	const log: Array<string> = [];
	const http = HttpClient.make((request) =>
		Effect.gen(function* () {
			if (request.method === "POST") {
				yield* options.onCreate ?? Effect.void;
				return HttpClientResponse.fromWeb(request, Response.json(RUN));
			}
			const body = request.body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(request.body.body)) : {};
			log.push(`sent ${body.conclusion}`);
			const instead = yield* Effect.onInterrupt(onConclude, () => Effect.sync(() => log.push("aborted")));
			if (instead instanceof Response) return HttpClientResponse.fromWeb(request, instead);
			log.push("answered");
			return HttpClientResponse.fromWeb(request, Response.json(RUN));
		}),
	);
	const client = GitHubClient.layerFromToken({
		token: Redacted.make("ghs_test"),
		retry: options.retry ?? RetryPolicy.none,
	}).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, http)));
	return { log, layer: CheckRun.layer.pipe(Layer.provideMerge(Layer.mergeAll(client, Repo.layer(REPO)))) };
};

/** Start the bracket, interrupt it once `use` runs, and hand back its fiber. */
const interruptedInUse = (github: ReturnType<typeof gitHub>, use: Effect.Effect<unknown, string> = Effect.never) =>
	Effect.gen(function* () {
		const started = yield* Deferred.make<void>();
		const fiber = yield* Effect.forkChild(
			Effect.flatMap(CheckRun.CheckRun, (checks) =>
				checks.withCheckRun("build", "sha", () => Effect.andThen(Deferred.succeed(started, undefined), use)),
			).pipe(Effect.provide(github.layer)),
		);
		yield* Deferred.await(started);
		// Lets what follows the signal in `use` start, so that the interrupt reaches it.
		yield* TestClock.adjust(Duration.zero);
		yield* Effect.forkChild(Fiber.interrupt(fiber), { startImmediately: true });
		yield* TestClock.adjust(Duration.zero);
		return fiber;
	});

/** The bracket is held for exactly `held`, and then ends interrupted. */
const assertReleasedAt = (fiber: Fiber.Fiber<unknown, unknown>, held: Duration.Duration) =>
	Effect.gen(function* () {
		yield* TestClock.adjust(Duration.millis(Duration.toMillis(held) - 1));
		assert.isUndefined(fiber.pollUnsafe(), "the bracket waits the whole time");
		yield* TestClock.adjust(Duration.millis(1));
		const exit = fiber.pollUnsafe();
		if (exit === undefined) return assert.fail(`the interrupt was held past ${Duration.toSeconds(held)} seconds`);
		assert.isTrue(Exit.hasInterrupts(exit));
	});

describe("withCheckRun's concluding write", () => {
	it.effect("releases an interrupt of `use` after 30 seconds when GitHub never answers", () =>
		Effect.gen(function* () {
			const github = gitHub(Effect.never);
			const fiber = yield* interruptedInUse(github);
			yield* assertReleasedAt(fiber, Duration.seconds(30));
			// The request ended with the bracket: nothing of it runs on.
			assert.deepStrictEqual(github.log, ["sent cancelled", "aborted"]);
		}),
	);

	it.effect("releases an interrupt of the create after 30 seconds when GitHub never answers", () =>
		Effect.gen(function* () {
			const created = yield* Deferred.make<void>();
			const answer = yield* Deferred.make<void>();
			const github = gitHub(Effect.never, {
				onCreate: Effect.andThen(Deferred.succeed(created, undefined), Deferred.await(answer)),
			});
			const fiber = yield* Effect.forkChild(
				Effect.flatMap(CheckRun.CheckRun, (checks) => checks.withCheckRun("build", "sha", () => Effect.never)).pipe(
					Effect.provide(github.layer),
				),
			);
			yield* Deferred.await(created);
			yield* Effect.forkChild(Fiber.interrupt(fiber), { startImmediately: true });
			yield* Deferred.succeed(answer, undefined);
			yield* TestClock.adjust(Duration.zero);
			assert.deepStrictEqual(github.log, ["sent cancelled"]);
			yield* assertReleasedAt(fiber, Duration.seconds(30));
			assert.deepStrictEqual(github.log, ["sent cancelled", "aborted"]);
		}),
	);

	it.effect("concludes the run when GitHub answers after 29 seconds, and waits no longer", () =>
		Effect.gen(function* () {
			const github = gitHub(Effect.sleep(Duration.seconds(29)));
			const fiber = yield* interruptedInUse(github);
			yield* assertReleasedAt(fiber, Duration.seconds(29));
			assert.deepStrictEqual(github.log, ["sent cancelled", "answered"]);
		}),
	);

	it.effect("counts the client's retries, and sends nothing after the release", () =>
		Effect.gen(function* () {
			const throttled = Effect.sync(() => new Response("{}", { status: 429, headers: { "retry-after": "60" } }));
			const github = gitHub(throttled, { retry: RetryPolicy.standard });
			const fiber = yield* interruptedInUse(github);
			yield* assertReleasedAt(fiber, Duration.seconds(30));
			yield* TestClock.adjust(Duration.minutes(10));
			assert.deepStrictEqual(github.log, ["sent cancelled"]);
		}),
	);

	it.effect("releases an interrupt whose `use` also failed while it stopped", () =>
		Effect.gen(function* () {
			const github = gitHub(Effect.never);
			const fiber = yield* interruptedInUse(
				github,
				Effect.onInterrupt(Effect.never, () => Effect.die("cleanup")),
			);
			yield* assertReleasedAt(fiber, Duration.seconds(30));
			assert.deepStrictEqual(github.log, ["sent failure", "aborted"]);
		}),
	);

	for (const [outcome, use] of [
		["success", Effect.void],
		["failure", Effect.fail("no")],
	] as const) {
		it.effect(`has no limit when \`use\` ends in ${outcome}`, () =>
			Effect.gen(function* () {
				const answer = yield* Deferred.make<void>();
				const github = gitHub(Deferred.await(answer));
				const fiber = yield* Effect.forkChild(
					Effect.flatMap(CheckRun.CheckRun, (checks) =>
						checks.withCheckRun("build", "sha", (): Effect.Effect<void, string> => use),
					).pipe(Effect.provide(github.layer)),
				);
				yield* TestClock.adjust(Duration.hours(1));
				assert.isUndefined(fiber.pollUnsafe());
				assert.deepStrictEqual(github.log, [`sent ${outcome}`]);
				yield* Deferred.succeed(answer, undefined);
				const exit = yield* Fiber.await(fiber);
				assert.strictEqual(Exit.isSuccess(exit), outcome === "success");
				assert.deepStrictEqual(github.log, [`sent ${outcome}`, "answered"]);
			}),
		);
	}
});
