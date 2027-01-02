import { assert, describe, it } from "@effect/vitest";
import { Duration, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { WorkflowDispatch } from "../src/WorkflowDispatch.js";
import type { Reply } from "./fixtures.js";
import { harness } from "./harness.js";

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
				Effect.flatMap(WorkflowDispatch, (workflows) =>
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
