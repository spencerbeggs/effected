import { assert, describe, it } from "@effect/vitest";
import { Deferred, Duration, Effect, Exit, Fiber, Layer, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import * as CheckRun from "../src/CheckRun.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as Repo from "../src/Repo.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import { REPO } from "./harness.js";

const RUN = {
	id: 11,
	name: "build",
	status: "in_progress",
	conclusion: null,
	html_url: "https://x/11",
	head_sha: "sha",
};

/**
 * GitHub, with `onCreate` run between storing the check run and answering with
 * it. An `onCreate` that gives a `Response` answers with that instead.
 */
const gitHub = (onCreate: Effect.Effect<unknown>, retry = RetryPolicy.none) => {
	const sent: Array<string> = [];
	const http = HttpClient.make((request) =>
		Effect.gen(function* () {
			const body = request.body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(request.body.body)) : {};
			sent.push(`${request.method} ${body.conclusion ?? body.status}`);
			const instead = request.method === "POST" ? yield* onCreate : undefined;
			if (instead instanceof Response) return HttpClientResponse.fromWeb(request, instead);
			return HttpClientResponse.fromWeb(request, Response.json(RUN));
		}),
	);
	const client = GitHubClient.layerFromToken({ token: Redacted.make("ghs_test"), retry }).pipe(
		Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
	);
	return {
		sent,
		layer: CheckRun.layer.pipe(Layer.provideMerge(Layer.mergeAll(client, Repo.layer(REPO)))),
	};
};

const bracket = (used: Array<number>) =>
	Effect.flatMap(CheckRun.CheckRun, (checks) =>
		checks.withCheckRun("build", "sha", (id) =>
			Effect.andThen(
				Effect.sync(() => used.push(id)),
				Effect.never,
			),
		),
	);

describe("withCheckRun interrupted before `use` starts", () => {
	it.effect("concludes a run GitHub created while its answer was on the way", () =>
		Effect.gen(function* () {
			const created = yield* Deferred.make<void>();
			const answer = yield* Deferred.make<void>();
			const { sent, layer } = gitHub(Effect.andThen(Deferred.succeed(created, undefined), Deferred.await(answer)));
			const used: Array<number> = [];
			const fiber = yield* Effect.forkChild(bracket(used).pipe(Effect.provide(layer)));
			yield* Deferred.await(created);
			const interrupting = yield* Effect.forkChild(Fiber.interrupt(fiber), { startImmediately: true });
			yield* Deferred.succeed(answer, undefined);
			yield* Fiber.join(interrupting);
			const exit = yield* Fiber.await(fiber);
			assert.isTrue(Exit.hasInterrupts(exit));
			assert.deepStrictEqual(used, []);
			assert.deepStrictEqual(sent, ["POST in_progress", "PATCH cancelled"]);
		}),
	);

	it.effect("concludes a run when the interrupt lands between the answer and `use`", () =>
		Effect.gen(function* () {
			// The bracket's own fiber is told to stop with the answer in hand, so nothing is left to wait for.
			const bracketed: { current?: Fiber.Fiber<unknown, unknown> } = {};
			const { sent, layer } = gitHub(Effect.sync(() => bracketed.current?.interruptUnsafe()));
			const used: Array<number> = [];
			const fiber = yield* Effect.forkChild(bracket(used).pipe(Effect.provide(layer)));
			bracketed.current = fiber;
			const exit = yield* Fiber.await(fiber);
			assert.isTrue(Exit.hasInterrupts(exit));
			assert.deepStrictEqual(used, []);
			assert.deepStrictEqual(sent, ["POST in_progress", "PATCH cancelled"]);
		}),
	);

	/** Interrupt the bracket once GitHub has the create, and say what had happened `after` that long. */
	const interrupted = (onCreate: Effect.Effect<unknown>, after: Duration.Duration, retry?: RetryPolicy.RetryPolicy) =>
		Effect.gen(function* () {
			const created = yield* Deferred.make<void>();
			const github = gitHub(Effect.andThen(Deferred.succeed(created, undefined), onCreate), retry);
			const used: Array<number> = [];
			const fiber = yield* Effect.forkChild(bracket(used).pipe(Effect.provide(github.layer)));
			yield* Deferred.await(created);
			// Lets the answer, if there is one, reach the client before the interrupt.
			yield* TestClock.adjust(Duration.zero);
			yield* Effect.forkChild(Fiber.interrupt(fiber), { startImmediately: true });
			yield* TestClock.adjust(after);
			return { fiber, sent: github.sent, used };
		});

	it.effect("gives up on a create that never answers once the grace has passed", () =>
		Effect.gen(function* () {
			const { fiber, sent, used } = yield* interrupted(Effect.never, Duration.millis(9_999));
			assert.strictEqual(fiber.pollUnsafe(), undefined, "it waits the whole grace");
			yield* TestClock.adjust(Duration.millis(1));
			const exit = fiber.pollUnsafe();
			if (exit === undefined) return assert.fail("the interrupt was held past the grace");
			assert.isTrue(Exit.hasInterrupts(exit));
			assert.deepStrictEqual(used, []);
			assert.deepStrictEqual(sent, ["POST in_progress"]);
		}),
	);

	it.effect("concludes a run whose create answers inside the grace, and waits no longer", () =>
		Effect.gen(function* () {
			const { fiber, sent, used } = yield* interrupted(Effect.sleep(Duration.seconds(9)), Duration.seconds(9));
			assert.isDefined(fiber.pollUnsafe());
			assert.deepStrictEqual(used, []);
			assert.deepStrictEqual(sent, ["POST in_progress", "PATCH cancelled"]);
		}),
	);

	it.effect("creates no run later when the client was waiting to ask again", () =>
		Effect.gen(function* () {
			const throttled = Effect.sync(() => new Response("{}", { status: 429, headers: { "retry-after": "30" } }));
			const { fiber, sent } = yield* interrupted(throttled, Duration.seconds(10), RetryPolicy.standard);
			assert.isDefined(fiber.pollUnsafe());
			yield* TestClock.adjust(Duration.minutes(10));
			assert.deepStrictEqual(sent, ["POST in_progress"]);
		}),
	);

	it.effect("passes on a create that fails during the grace, with nothing to conclude", () =>
		Effect.gen(function* () {
			const refused = Effect.as(Effect.sleep(Duration.seconds(2)), new Response("{}", { status: 404 }));
			const { fiber, sent } = yield* interrupted(refused, Duration.seconds(2));
			const exit = fiber.pollUnsafe();
			assert.isTrue(exit !== undefined && Exit.hasInterrupts(exit));
			assert.deepStrictEqual(sent, ["POST in_progress"]);
		}),
	);
});
