import { assert, describe, it } from "@effect/vitest";
import { Clock, Duration, Effect, Exit, Fiber, Layer, Redacted, Result, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import * as GitHubClient from "../src/GitHubClient.js";
import * as Repo from "../src/Repo.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import * as WorkflowDispatch from "../src/WorkflowDispatch.js";
import type { Reply } from "./fixtures.js";
import { REPO, harness } from "./harness.js";

/** One finished run of the list the fallback reads. */
const listed = (id: number, fields: { readonly path?: string | null; readonly workflow_id?: number }) => ({
	id,
	status: "completed",
	conclusion: "success",
	html_url: `https://github.com/acme/widget/actions/runs/${id}`,
	...fields,
});

const runs = (...workflow_runs: ReadonlyArray<object>): Reply => ({
	status: 200,
	body: { total_count: workflow_runs.length, workflow_runs },
});

/** The id of the run a dispatch answered 204 is matched to. */
const matched = (workflow: string, ...list: ReadonlyArray<object>) =>
	Effect.gen(function* () {
		const { base } = harness([{ status: 204 }, runs(...list)]);
		const fiber = yield* Effect.forkChild(
			Effect.provide(
				Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (workflows) =>
					workflows.dispatchAndWait(workflow, "main", {
						poll: { interval: Duration.seconds(1), timeout: Duration.seconds(3) },
					}),
				),
				WorkflowDispatch.layer.pipe(Layer.provideMerge(base)),
			).pipe(
				Effect.map((run) => run.id),
				Effect.orElseSucceed(() => "none" as const),
			),
		);
		yield* TestClock.adjust(Duration.seconds(30));
		return yield* Fiber.join(fiber);
	});

describe("WorkflowDispatch.dispatchAndWait finding its run in the list", () => {
	const CI = listed(5, { path: ".github/workflows/ci.yml", workflow_id: 777 });

	it.effect("passes over a run that reports no path", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* matched("ci.yml", listed(1, {}), listed(2, { path: null }), CI), 5);
			assert.strictEqual(yield* matched("ci.yml", listed(1, {})), "none");
		}),
	);

	it.effect("matches a whole file name, not the end of one", () =>
		Effect.gen(function* () {
			const other = listed(4, { path: ".github/workflows/other-ci.yml", workflow_id: 778 });
			assert.strictEqual(yield* matched("ci.yml", other, CI), 5);
			assert.strictEqual(yield* matched("other-ci.yml", CI, other), 4);
			assert.strictEqual(yield* matched("ci.yml", other), "none");
			assert.strictEqual(yield* matched(".github/workflows/ci.yml", other, CI), 5);
		}),
	);

	it.effect("matches a file name in a path that names the ref", () =>
		Effect.gen(function* () {
			for (const ref of ["main", "refs/heads/feat/a.yml"]) {
				const run = listed(6, { path: `.github/workflows/ci.yml@${ref}` });
				assert.strictEqual(yield* matched("ci.yml", run), 6, ref);
				assert.strictEqual(yield* matched("a.yml", run), "none", ref);
			}
		}),
	);

	it.effect("matches a numeric workflow id by id", () =>
		Effect.gen(function* () {
			const other = listed(4, { path: ".github/workflows/777", workflow_id: 778 });
			assert.strictEqual(yield* matched("777", other, CI), 5);
			assert.strictEqual(yield* matched("77", CI), "none");
		}),
	);
});

/** A busy repository on the 204 path: `others` runs of other workflows, newer than the one `ci.yml` dispatched. */
const busyRepository = (workflow: string, others: number) =>
	Effect.gen(function* () {
		const asked: Array<URL> = [];
		const own = { ...listed(5, { path: ".github/workflows/ci.yml", workflow_id: 777 }), event: "workflow_dispatch" };
		const pushed = { ...listed(6, { path: ".github/workflows/ci.yml", workflow_id: 777 }), event: "push" };
		const noise = Array.from({ length: others }, (_, index) => ({
			...listed(100 + index, { path: ".github/workflows/lint.yml", workflow_id: 778 }),
			event: "push",
		}));
		const github = HttpClient.make((request, url) =>
			Effect.sync(() => {
				if (request.method === "POST") return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }));
				asked.push(url);
				const workflowId = /\/actions\/workflows\/([^/]+)\/runs$/.exec(url.pathname)?.[1];
				const event = url.searchParams.get("event");
				const found = (workflowId === undefined ? [...noise, pushed, own] : [pushed, own])
					.filter((run) => event === null || run.event === event)
					.slice(0, Number(url.searchParams.get("per_page") ?? 30));
				return HttpClientResponse.fromWeb(
					request,
					// GitHub documents an id or a file name here, so the fake answers only those.
					workflowId === undefined || ["777", "ci.yml"].includes(workflowId)
						? Response.json({ total_count: found.length, workflow_runs: found })
						: Response.json({ message: "Not Found" }, { status: 404 }),
				);
			}),
		);
		const client = GitHubClient.layerFromToken({ token: Redacted.make("ghs_test"), retry: RetryPolicy.none }).pipe(
			Layer.provide(Layer.succeed(HttpClient.HttpClient, github)),
		);
		const poll = { interval: Duration.seconds(1), timeout: Duration.seconds(3) };
		const fiber = yield* Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (workflows) =>
			workflows.dispatchAndWait(workflow, "main", { poll }),
		).pipe(
			Effect.provide(WorkflowDispatch.layer.pipe(Layer.provideMerge(Layer.mergeAll(client, Repo.layer(REPO))))),
			Effect.result,
			Effect.forkChild,
		);
		yield* TestClock.adjust(Duration.seconds(30));
		const settled = yield* Fiber.join(fiber);
		return { found: Result.isSuccess(settled) ? settled.success.id : settled.failure._tag, asked };
	});

describe("WorkflowDispatch.dispatchAndWait finding its run in a busy repository", () => {
	for (const workflow of ["ci.yml", ".github/workflows/ci.yml", "777"]) {
		it.effect(`lists the runs of the workflow itself, given as ${workflow}`, () =>
			Effect.gen(function* () {
				const { found, asked } = yield* busyRepository(workflow, 40);
				assert.strictEqual(found, 5);
				const expected = workflow === "777" ? "777" : "ci.yml";
				assert.strictEqual(asked[0]?.pathname, `/repos/acme/widget/actions/workflows/${expected}/runs`);
				assert.strictEqual(asked[0]?.searchParams.get("branch"), "main");
				assert.strictEqual(asked[0]?.searchParams.get("event"), "workflow_dispatch");
				assert.match(asked[0]?.searchParams.get("created") ?? "", /^>=/);
			}),
		);
	}
});

/**
 * GitHub, on the test's clock: a dispatch answers at once, and each read of the run takes `readTakes`. The run
 * finishes after `finishedAfter` reads, or at `finishesAt` on the clock. From `failsFrom` on, a read answers 502.
 */
const onTheClock = (options: {
	readonly readTakes: Duration.Duration;
	readonly finishedAfter?: number;
	readonly finishesAt?: Duration.Duration;
	readonly failsFrom?: Duration.Duration;
	readonly retry?: RetryPolicy.RetryPolicy;
	readonly poll?: WorkflowDispatch.PollOptions;
}) => {
	const sent: Array<string> = [];
	let reads = 0;
	const json = (body: unknown) => Response.json(body);
	const github = HttpClient.make((request) =>
		Effect.gen(function* () {
			sent.push(request.method);
			if (request.method === "POST") {
				const body = { workflow_run_id: 9, run_url: "https://api/9", html_url: "https://web/9" };
				return HttpClientResponse.fromWeb(request, json(body));
			}
			const now = yield* Clock.currentTimeMillis;
			if (now >= Duration.toMillis(options.failsFrom ?? Duration.infinity)) {
				return HttpClientResponse.fromWeb(request, new Response("{}", { status: 502 }));
			}
			yield* Effect.sleep(options.readTakes);
			reads += 1;
			const done =
				reads > (options.finishedAfter ?? Number.POSITIVE_INFINITY) ||
				now >= Duration.toMillis(options.finishesAt ?? Duration.infinity);
			const status = done ? "completed" : "in_progress";
			return HttpClientResponse.fromWeb(request, json({ id: 9, status, html_url: "https://web/9" }));
		}),
	);
	const client = GitHubClient.layerFromToken({
		token: Redacted.make("ghs_test"),
		retry: options.retry ?? RetryPolicy.none,
	}).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, github)));
	const wait = Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (workflows) =>
		workflows.dispatchAndWait("ci.yml", "main", { poll: options.poll }),
	).pipe(
		Effect.provide(WorkflowDispatch.layer.pipe(Layer.provideMerge(Layer.mergeAll(client, Repo.layer(REPO))))),
		Effect.result,
	);
	return { sent, wait };
};

const EVERY_SECOND_FOR_TEN = { interval: Duration.seconds(1), timeout: Duration.seconds(10) };

describe("WorkflowDispatch.dispatchAndWait running out of time", () => {
	for (const [what, readTakes, endsAt] of [
		["the time its requests take counts", Duration.seconds(4), 14_000],
		["a request that never answers is stopped, and so is the last one", Duration.infinity, 20_000],
		["requests that answer at once change nothing", Duration.zero, 10_000],
	] as const) {
		it.effect(`ends one request after the timeout at most: ${what}`, () =>
			Effect.gen(function* () {
				const { wait } = onTheClock({ readTakes, poll: EVERY_SECOND_FOR_TEN });
				const fiber = yield* Effect.forkChild(wait);
				yield* TestClock.adjust(Duration.millis(endsAt - 1));
				assert.strictEqual(fiber.pollUnsafe(), undefined, "it waits the whole timeout and the last check");
				yield* TestClock.adjust(Duration.millis(1));
				const exit = fiber.pollUnsafe();
				if (exit === undefined || Exit.isFailure(exit) || Result.isSuccess(exit.value)) {
					return assert.fail("the wait went on past its timeout");
				}
				const error = exit.value.failure;
				if (error._tag !== "RunTimeoutError") return assert.fail(`failed with ${error._tag}`);
				assert.strictEqual(error.workflow, "ci.yml");
				assert.strictEqual(error.ref, "main");
				assert.deepStrictEqual(error.timeout, Duration.seconds(10));
				assert.strictEqual(error.message, "workflow ci.yml was not seen to finish within 10s");
				assert.isFalse("status" in error);
			}),
		);
	}

	it.effect("answers a run that finishes inside the timeout", () =>
		Effect.gen(function* () {
			const { wait } = onTheClock({ readTakes: Duration.seconds(2), finishedAfter: 2, poll: EVERY_SECOND_FOR_TEN });
			const fiber = yield* Effect.forkChild(wait);
			yield* TestClock.adjust(Duration.seconds(10));
			const settled = yield* Fiber.join(fiber);
			assert.isTrue(Result.isSuccess(settled) && settled.success.isDone);
		}),
	);

	for (const [what, interval, finishesAt, reads] of [
		["with an interval as long as the timeout", Duration.seconds(10), Duration.seconds(4), 2],
		["with an interval longer than the timeout", Duration.minutes(1), Duration.seconds(10), 2],
		["between the last check and the timeout", Duration.seconds(4), Duration.seconds(9), 4],
	] as const) {
		it.effect(`answers a run that finishes ${what}`, () =>
			Effect.gen(function* () {
				const poll = { interval, timeout: Duration.seconds(10) };
				const { sent, wait } = onTheClock({ readTakes: Duration.zero, finishesAt, poll });
				const fiber = yield* Effect.forkChild(wait);
				yield* TestClock.adjust(Duration.seconds(10));
				const settled = yield* Fiber.join(fiber);
				assert.isTrue(Result.isSuccess(settled) && settled.success.isDone);
				assert.strictEqual(sent.length, 1 + reads, "one check at the timeout, not two");
			}),
		);
	}

	it.effect("sends the last check once, and runs out when GitHub cannot answer it", () =>
		Effect.gen(function* () {
			const { sent, wait } = onTheClock({
				readTakes: Duration.zero,
				failsFrom: Duration.seconds(10),
				retry: RetryPolicy.standard,
				poll: { interval: Duration.seconds(10), timeout: Duration.seconds(10) },
			});
			const fiber = yield* Effect.forkChild(wait);
			yield* TestClock.adjust(Duration.seconds(10));
			const exit = fiber.pollUnsafe();
			if (exit === undefined || Exit.isFailure(exit) || Result.isSuccess(exit.value)) {
				return assert.fail("the last check was asked again");
			}
			assert.strictEqual(exit.value.failure._tag, "RunTimeoutError");
			assert.deepStrictEqual(sent, ["POST", "GET", "GET"]);
		}),
	);

	it.effect("refuses an interval or a timeout that is not longer than zero, and dispatches nothing", () =>
		Effect.gen(function* () {
			for (const [named, poll] of [
				["interval", { interval: Duration.zero, timeout: Duration.seconds(10) }],
				["interval", { interval: Duration.seconds(-1), timeout: Duration.seconds(10) }],
				["timeout", { interval: Duration.seconds(1), timeout: Duration.zero }],
				["timeout", { timeout: Duration.seconds(-1) }],
			] as const) {
				// The run finishes in the end, so a poll with no pause between its reads ends here rather than hanging.
				const { sent, wait } = onTheClock({
					readTakes: Duration.zero,
					finishedAfter: 50,
					poll,
				});
				const fiber = yield* Effect.forkChild(wait);
				yield* TestClock.adjust(Duration.seconds(20));
				const settled = yield* Fiber.join(fiber);
				assert.deepStrictEqual(sent, []);
				if (Result.isSuccess(settled)) return assert.fail("it polled");
				if (settled.failure._tag !== "GitHubError") return assert.fail(`failed with ${settled.failure._tag}`);
				assert.strictEqual(settled.failure.kind, "refused");
				assert.include(settled.failure.reason, `poll.${named}`);
				assert.isUndefined(settled.failure.status);
			}
		}),
	);

	it.effect("encodes its error and reads it back", () =>
		Effect.gen(function* () {
			const error = new WorkflowDispatch.RunTimeoutError({
				workflow: "ci.yml",
				ref: "main",
				timeout: Duration.minutes(5),
			});
			const encoded = yield* Schema.encodeEffect(WorkflowDispatch.RunTimeoutError)(error);
			assert.deepStrictEqual<unknown>(encoded, {
				_tag: "RunTimeoutError",
				workflow: "ci.yml",
				ref: "main",
				timeout: 300_000,
			});
			assert.deepStrictEqual(yield* Schema.decodeEffect(WorkflowDispatch.RunTimeoutError)(encoded), error);
		}),
	);
});
