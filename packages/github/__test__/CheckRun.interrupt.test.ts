import { assert, describe, it } from "@effect/vitest";
import { Deferred, Effect, Exit, Fiber, Layer, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { CheckRun } from "../src/CheckRun.js";
import { GitHubClient } from "../src/GitHubClient.js";
import { Repo } from "../src/Repo.js";
import { RetryPolicy } from "../src/Resilience.js";
import { REPO } from "./harness.js";

const RUN = {
	id: 11,
	name: "build",
	status: "in_progress",
	conclusion: null,
	html_url: "https://x/11",
	head_sha: "sha",
};

/** GitHub, with `onCreate` run between storing the check run and answering with it. */
const gitHub = (onCreate: Effect.Effect<void>) => {
	const sent: Array<string> = [];
	const http = HttpClient.make((request) =>
		Effect.gen(function* () {
			const body = request.body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(request.body.body)) : {};
			sent.push(`${request.method} ${body.conclusion ?? body.status}`);
			if (request.method === "POST") yield* onCreate;
			return HttpClientResponse.fromWeb(request, Response.json(RUN));
		}),
	);
	const client = GitHubClient.layerFromToken({ token: Redacted.make("ghs_test"), retry: RetryPolicy.none }).pipe(
		Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
	);
	return {
		sent,
		layer: CheckRun.layer.pipe(Layer.provideMerge(Layer.mergeAll(client, Repo.layer(REPO)))),
	};
};

const bracket = (used: Array<number>) =>
	Effect.flatMap(CheckRun, (checks) =>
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
			const { sent, layer } = gitHub(Effect.withFiber((fiber) => Effect.sync(() => fiber.interruptUnsafe())));
			const used: Array<number> = [];
			const fiber = yield* Effect.forkChild(bracket(used).pipe(Effect.provide(layer)));
			const exit = yield* Fiber.await(fiber);
			assert.isTrue(Exit.hasInterrupts(exit));
			assert.deepStrictEqual(used, []);
			assert.deepStrictEqual(sent, ["POST in_progress", "PATCH cancelled"]);
		}),
	);
});
