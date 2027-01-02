import { assert, describe, it } from "@effect/vitest";
import { Duration, Effect, Exit, Fiber, Layer, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import * as CheckRun from "../src/CheckRun.js";
import * as PageOptions from "../src/PageOptions.js";
import type * as Repo from "../src/Repo.js";
import type { Reply } from "./fixtures.js";
import { linkNext } from "./fixtures.js";
import { defectMessage, harness } from "./harness.js";

const drive = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (check: CheckRun.CheckRun["Service"]) => Effect.Effect<A, E, Repo.Repo>,
) =>
	Effect.gen(function* () {
		const { script, base } = harness(replies);
		const value = yield* Effect.provide(
			Effect.flatMap(CheckRun.CheckRun, use),
			CheckRun.layer.pipe(Layer.provideMerge(base)),
		);
		return { value, script };
	});

/** A check run as GitHub's REST schema describes it, every field present. */
const wireRun = (overrides: Record<string, unknown> = {}) => ({
	id: 4,
	head_sha: "009b8a3a9ccbb128af87f9b1c0f4c62e8a304f6d",
	node_id: "MDg6Q2hlY2tSdW40",
	external_id: "42",
	url: "https://api.github.com/repos/acme/widget/check-runs/4",
	html_url: "https://github.com/acme/widget/runs/4",
	details_url: "https://example.com/details",
	status: "completed",
	conclusion: "neutral",
	started_at: "2018-05-04T01:14:52Z",
	completed_at: "2018-05-04T01:15:52Z",
	output: {
		title: "Mighty Readme report",
		summary: "There are 0 failures.",
		text: "long-form text that must not be kept",
		annotations_count: 2,
		annotations_url: "https://api.github.com/repos/acme/widget/check-runs/4/annotations",
	},
	name: "mighty_readme",
	check_suite: { id: 5 },
	app: null,
	pull_requests: [],
	...overrides,
});

describe("CheckRunRef projection", () => {
	it.effect("decodes every documented field, keeping the web url under `url`", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: wireRun() }], (check) => check.get(4));
			assert.deepStrictEqual(
				value,
				CheckRun.CheckRunRef.make({
					id: 4,
					name: "mighty_readme",
					url: "https://github.com/acme/widget/runs/4",
					status: "completed",
					externalId: "42",
					headSha: "009b8a3a9ccbb128af87f9b1c0f4c62e8a304f6d",
					nodeId: "MDg6Q2hlY2tSdW40",
					conclusion: "neutral",
					startedAt: "2018-05-04T01:14:52Z",
					completedAt: "2018-05-04T01:15:52Z",
					detailsUrl: "https://example.com/details",
					htmlUrl: "https://github.com/acme/widget/runs/4",
					apiUrl: "https://api.github.com/repos/acme/widget/check-runs/4",
					checkSuiteId: 5,
					output: CheckRun.ReportedOutput.make({
						title: "Mighty Readme report",
						summary: "There are 0 failures.",
						annotationsCount: 2,
					}),
				}),
			);
		}),
	);

	it.effect("keeps GitHub's nulls: no web url, no suite, an unfinished run", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[
					{
						status: 200,
						body: wireRun({
							html_url: null,
							details_url: null,
							check_suite: null,
							status: "queued",
							conclusion: null,
							started_at: null,
							completed_at: null,
							output: { title: null, summary: null, text: null, annotations_count: 0, annotations_url: "x" },
						}),
					},
				],
				(check) => check.get(4),
			);
			assert.strictEqual(value.url, "");
			assert.isNull(value.htmlUrl);
			assert.isNull(value.detailsUrl);
			assert.isNull(value.checkSuiteId);
			assert.isNull(value.conclusion);
			assert.isNull(value.startedAt);
			assert.isNull(value.completedAt);
			assert.deepStrictEqual(
				value.output,
				CheckRun.ReportedOutput.make({ title: null, summary: null, annotationsCount: 0 }),
			);
		}),
	);

	it.effect("decodes a stale conclusion, which only GitHub can set", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: wireRun({ conclusion: "stale" }) }], (check) =>
				check.get(4),
			);
			assert.strictEqual(value.conclusion, "stale");
		}),
	);

	it.effect("refuses a status outside the documented set with a typed decode error", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: wireRun({ status: "mystery" }) }], (check) =>
				Effect.flip(check.get(4)),
			);
			assert.deepStrictEqual([value.kind, value.operation], ["decode", "CheckRun.get"]);
		}),
	);
});

describe("CheckRunRef projection of a malformed output", () => {
	// GitHub's schema makes `output` a required object. A null one is malformed
	// input and must fail typed: a defect here escapes every GitHubError handler,
	// including the bracket's finalizer.
	for (const operation of ["get", "update", "complete", "create"] as const) {
		it.effect(`${operation} fails with a decode error on output: null`, () =>
			Effect.gen(function* () {
				const { value } = yield* drive([{ status: 200, body: wireRun({ output: null }) }], (check) =>
					Effect.flip(
						operation === "get"
							? check.get(4)
							: operation === "update"
								? check.update(4)
								: operation === "complete"
									? check.complete(4, "success")
									: check.create("n", "sha"),
					),
				);
				assert.deepStrictEqual([value.kind, value.operation], ["decode", `CheckRun.${operation}`]);
			}),
		);
	}

	it.effect("list fails with a decode error on a run whose output is null", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[{ status: 200, body: { total_count: 1, check_runs: [wireRun({ output: null })] } }],
				(check) => Effect.flip(check.list("abc")),
			);
			assert.deepStrictEqual([value.kind, value.operation], ["decode", "CheckRun.list"]);
		}),
	);

	it.effect("list fails with a decode error on a null run", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: { total_count: 1, check_runs: [null] } }], (check) =>
				Effect.flip(check.list("abc")),
			);
			assert.deepStrictEqual([value.kind, value.operation], ["decode", "CheckRun.list"]);
		}),
	);

	it.effect("an output that is not an object fails typed too", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: wireRun({ output: "oops" }) }], (check) =>
				Effect.flip(check.get(4)),
			);
			assert.strictEqual(value.kind, "decode");
		}),
	);
});

describe("CheckRun.update and complete answer the run", () => {
	it.effect("update answers the PATCH response, over one request", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: wireRun({ status: "in_progress", conclusion: null }) }],
				(check) =>
					check.update(4, CheckRun.Output.make({ title: "t", summary: "s" }), { detailsUrl: "https://example.com/d" }),
			);
			assert.instanceOf(value, CheckRun.CheckRunRef);
			assert.deepStrictEqual([value.id, value.status], [4, "in_progress"]);
			assert.lengthOf(script.calls, 1);
			assert.strictEqual(script.calls[0]?.method, "PATCH");
			const body = JSON.parse(script.calls[0]?.body ?? "{}");
			assert.deepStrictEqual([body.output, body.details_url], [{ title: "t", summary: "s" }, "https://example.com/d"]);
		}),
	);

	it.effect("complete answers the finished run", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: wireRun({ conclusion: "success", status: "completed" }) }],
				(check) => check.complete(4, "success"),
			);
			assert.instanceOf(value, CheckRun.CheckRunRef);
			assert.deepStrictEqual([value.conclusion, value.status], ["success", "completed"]);
			assert.lengthOf(script.calls, 1);
			const body = JSON.parse(script.calls[0]?.body ?? "{}");
			assert.deepStrictEqual([body.status, body.conclusion], ["completed", "success"]);
			assert.isString(body.completed_at);
		}),
	);

	const unreadable: Reply = { status: 200, body: { id: 4, name: "n", status: "mystery" } };

	for (const operation of ["update", "complete"] as const) {
		it.effect(`${operation} fails decode on an answer it cannot read, after the one write went out`, () =>
			Effect.gen(function* () {
				const { value, script } = yield* drive([unreadable], (check) =>
					Effect.flip(operation === "update" ? check.update(4) : check.complete(4, "success")),
				);
				assert.deepStrictEqual([value.kind, value.operation], ["decode", `CheckRun.${operation}`]);
				assert.deepStrictEqual(
					script.calls.map((call) => call.method),
					["PATCH"],
				);
			}),
		);
	}

	// The bracket has no use for the answer, and a run GitHub has concluded must
	// not fail the program over a field nobody asked to read.
	it.effect("withCheckRun succeeds when the answer to its conclusion cannot be read", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive([{ status: 201, body: wireRun() }, unreadable], (check) =>
				check.withCheckRun("lint", "abc", () => Effect.succeed("done")),
			);
			assert.strictEqual(value, "done");
			assert.deepStrictEqual(
				script.calls.map((call) => call.method),
				["POST", "PATCH"],
			);
		}),
	);

	it("has no second member for the run", () => {
		const members = Object.keys(CheckRun.makeTest());
		assert.include(members, "complete");
		assert.notInclude(members, "completeRef");
		assert.notInclude(members, "updateRef");
	});
});

// GitHub's checks API can 404 a PATCH sent right after the POST that created
// the run (#1330), so both PATCH routes retry a 404, and only a 404.
describe("CheckRun PATCH after a fresh create", () => {
	const notFound: Reply = { status: 404, body: { message: "Not Found" } };

	/** Runs `use` on a fork and walks `TestClock` past the whole retry budget. */
	const driveTimed = <A, E>(
		replies: ReadonlyArray<Reply>,
		use: (check: CheckRun.CheckRun["Service"]) => Effect.Effect<A, E, Repo.Repo>,
	) =>
		Effect.gen(function* () {
			const fiber = yield* Effect.forkChild(Effect.exit(drive(replies, use)));
			yield* TestClock.adjust(Duration.seconds(2));
			return yield* Fiber.join(fiber);
		});

	it.effect("complete succeeds once the run becomes visible, resending one completed_at", () =>
		Effect.gen(function* () {
			const exit = yield* driveTimed([notFound, notFound, { status: 200, body: wireRun() }], (check) =>
				check.complete(4, "success"),
			);
			assert.strictEqual(exit._tag, "Success");
			if (exit._tag !== "Success") return;
			const calls = exit.value.script.calls;
			assert.lengthOf(calls, 3);
			const stamps = calls.map((call) => JSON.parse(call.body ?? "{}").completed_at);
			assert.strictEqual(new Set(stamps).size, 1);
		}),
	);

	it.effect("update fails with the original 404 after three retries", () =>
		Effect.gen(function* () {
			const exit = yield* driveTimed([notFound], (check) => Effect.flip(check.update(4)));
			assert.strictEqual(exit._tag, "Success");
			if (exit._tag !== "Success") return;
			assert.deepStrictEqual([exit.value.value.kind, exit.value.value.status], ["notFound", 404]);
			assert.lengthOf(exit.value.script.calls, 4);
		}),
	);

	it.effect("waits on Clock: no retry is sent before the first 250ms", () =>
		Effect.gen(function* () {
			const { script, base } = harness([notFound, { status: 200, body: wireRun() }]);
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.flatMap(CheckRun.CheckRun, (check) => check.update(4)),
					CheckRun.layer.pipe(Layer.provideMerge(base)),
				),
			);
			yield* TestClock.adjust(Duration.millis(249));
			assert.strictEqual(script.count(), 1);
			yield* TestClock.adjust(Duration.millis(1));
			const ref = yield* Fiber.join(fiber);
			assert.strictEqual(ref.id, 4);
			assert.strictEqual(script.count(), 2);
		}),
	);

	it.effect("does not retry a status other than 404", () =>
		Effect.gen(function* () {
			const exit = yield* driveTimed([{ status: 422, body: { message: "Invalid" } }], (check) =>
				Effect.flip(check.complete(4, "success")),
			);
			assert.strictEqual(exit._tag, "Success");
			if (exit._tag !== "Success") return;
			assert.lengthOf(exit.value.script.calls, 1);
		}),
	);
});

describe("CheckRun.list", () => {
	it.effect("sends each filter and walks every page", () =>
		Effect.gen(function* () {
			const page = (ids: ReadonlyArray<number>) => ({
				total_count: 3,
				check_runs: ids.map((id) => wireRun({ id, name: "lint" })),
			});
			const { value, script } = yield* drive(
				[
					{ status: 200, body: page([1, 2]), headers: linkNext("https://api.github.com/next?page=2") },
					{ status: 200, body: page([3]) },
				],
				(check) => check.list("main", { checkName: "lint", appId: 15368, status: "completed", filter: "all" }),
			);
			assert.deepStrictEqual(
				value.map((run) => run.id),
				[1, 2, 3],
			);
			assert.strictEqual(script.calls[0]?.path, "/repos/acme/widget/commits/main/check-runs");
			const query = script.queryOf(0);
			assert.deepStrictEqual(
				[query.get("check_name"), query.get("app_id"), query.get("status"), query.get("filter")],
				["lint", "15368", "completed", "all"],
			);
			assert.lengthOf(script.calls, 2);
		}),
	);

	it.effect("sends no filter it was not given", () =>
		Effect.gen(function* () {
			const { script } = yield* drive([{ status: 200, body: { total_count: 0, check_runs: [] } }], (check) =>
				check.list("abc"),
			);
			const query = script.queryOf(0);
			for (const key of ["check_name", "app_id", "status", "filter"]) assert.isNull(query.get(key), key);
		}),
	);

	it.effect("honours maxPages", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{
						status: 200,
						body: { total_count: 2, check_runs: [wireRun({ id: 1 })] },
						headers: linkNext("https://api.github.com/next?page=2"),
					},
					{ status: 200, body: { total_count: 2, check_runs: [wireRun({ id: 2 })] } },
				],
				(check) => check.list("abc", { page: PageOptions.PageOptions.make({ perPage: 1, maxPages: 1 }) }),
			);
			assert.lengthOf(value, 1);
			assert.lengthOf(script.calls, 1);
		}),
	);
});

describe("CheckRun.makeTest", () => {
	it.effect("dies when run, naming an unstubbed new member", () =>
		Effect.gen(function* () {
			const double = CheckRun.makeTest();
			for (const member of ["update", "updateIfOpen", "complete", "list", "findAllByExternalId"] as const) {
				const call = double[member] as (...args: Array<unknown>) => Effect.Effect<unknown, unknown>;
				const exit = yield* Effect.exit(call(1, "x"));
				assert.match(defectMessage(exit) ?? "", new RegExp(`${member}\\(\\) was called but not stubbed`));
			}
		}),
	);
});

describe("CheckRun.create with an output", () => {
	it.effect("sends the output in the creating POST, encoded and capped as update encodes it", () =>
		Effect.gen(function* () {
			const output = CheckRun.Output.make({
				title: "plan",
				summary: "✅".repeat(20_000),
				text: "details",
				annotations: [
					CheckRun.Annotation.make({
						path: "a.ts",
						startLine: 1,
						endLine: 2,
						level: "warning",
						message: "m",
						title: "t",
					}),
				],
			});
			const reply: Reply = { status: 201, body: wireRun({ status: "queued", conclusion: null }) };
			const created = yield* drive([reply], (check) =>
				check.create("lint", "abc", { status: "queued", externalId: "op-1", output }),
			);
			const updated = yield* drive([reply], (check) => check.update(4, output));
			assert.lengthOf(created.script.calls, 1);
			assert.strictEqual(created.script.calls[0]?.method, "POST");
			const body = JSON.parse(created.script.calls[0]?.body ?? "{}");
			assert.deepStrictEqual([body.status, body.external_id, body.started_at], ["queued", "op-1", undefined]);
			// The same wire output update sends, byte cap and annotation renames included.
			assert.deepStrictEqual(body.output, JSON.parse(updated.script.calls[0]?.body ?? "{}").output);
			assert.isAtMost(new TextEncoder().encode(body.output.summary).length, CheckRun.LIMIT_BYTES);
			assert.deepStrictEqual(body.output.annotations, [
				{ path: "a.ts", start_line: 1, end_line: 2, annotation_level: "warning", message: "m", title: "t" },
			]);
			assert.strictEqual(body.output.text, "details");
		}),
	);

	it.effect("sends no output key when none is given", () =>
		Effect.gen(function* () {
			const { script } = yield* drive([{ status: 201, body: wireRun() }], (check) => check.create("lint", "abc"));
			assert.isFalse("output" in JSON.parse(script.calls[0]?.body ?? "{}"));
		}),
	);
});

describe("CheckRun.findAllByExternalId", () => {
	const runAt = (id: number, name: string, externalId: string | null) =>
		wireRun({ id, name, external_id: externalId, status: "completed" });
	const page1 = {
		total_count: 6,
		check_runs: [runAt(10, "build", "op-a"), runAt(30, "test", "op-b"), runAt(5, "build", ""), runAt(6, "x", null)],
	};
	const page2 = {
		total_count: 6,
		// op-a's newest is on page 2, under another name; op-b's older re-run sits after its newest.
		check_runs: [runAt(40, "build-retry", "op-a"), runAt(20, "test", "op-b")],
	};
	const replies: ReadonlyArray<Reply> = [
		{ status: 200, body: page1, headers: linkNext("https://api.github.com/next?page=2") },
		{ status: 200, body: page2 },
	];

	it.effect("walks one paged listing of every run, with no name filter", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(replies, (check) =>
				check.findAllByExternalId("abc", ["op-b", "op-a", "op-missing", "", "op-a"]),
			);
			assert.lengthOf(script.calls, 2);
			assert.strictEqual(script.calls[0]?.path, "/repos/acme/widget/commits/abc/check-runs");
			const query = script.queryOf(0);
			assert.strictEqual(query.get("filter"), "all");
			assert.isNull(query.get("check_name"));
			// Newest per id is the highest id, across pages and names; given order kept, a miss absent.
			assert.deepStrictEqual(
				[...value].map(([externalId, run]) => [externalId, run.id]),
				[
					["op-b", 30],
					["op-a", 40],
				],
			);
		}),
	);

	it.effect("an empty id never matches a run created without one", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(replies, (check) => check.findAllByExternalId("abc", ["", "op-a"]));
			assert.deepStrictEqual([...value.keys()], ["op-a"]);
			assert.lengthOf(script.calls, 2);
		}),
	);

	it.effect("answers an empty map without a request when no id can match", () =>
		Effect.gen(function* () {
			for (const ids of [[], [""]] as const) {
				const { value, script } = yield* drive(replies, (check) => check.findAllByExternalId("abc", ids));
				assert.strictEqual(value.size, 0);
				assert.strictEqual(script.count(), 0);
			}
		}),
	);

	it.effect("agrees with findByExternalId on the same runs", () =>
		Effect.gen(function* () {
			const all = yield* drive(replies, (check) => check.findAllByExternalId("abc", ["op-b"]));
			const one = yield* drive(replies, (check) => check.findByExternalId("abc", "test", "op-b"));
			assert.isTrue(Option.isSome(one.value));
			assert.strictEqual(all.value.get("op-b")?.id, Option.getOrThrow(one.value).id);
		}),
	);
});

describe("CheckRun.updateIfOpen", () => {
	const output = CheckRun.Output.make({ title: "t", summary: "s" });

	it.effect("skips the PATCH when the run has already completed, answering the run it read", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: wireRun({ status: "completed", conclusion: "success" }) }],
				(check) => check.updateIfOpen(4, output, { status: "in_progress" }),
			);
			assert.isFalse(value.updated);
			assert.deepStrictEqual([value.run.status, value.run.conclusion], ["completed", "success"]);
			assert.lengthOf(script.calls, 1);
			assert.deepStrictEqual(
				[script.calls[0]?.method, script.calls[0]?.path],
				["GET", "/repos/acme/widget/check-runs/4"],
			);
		}),
	);

	it.effect("reads, then sends the PATCH update sends when the run is open", () =>
		Effect.gen(function* () {
			const patched: Reply = { status: 200, body: wireRun({ status: "in_progress", conclusion: null }) };
			const { value, script } = yield* drive(
				[{ status: 200, body: wireRun({ status: "queued", conclusion: null }) }, patched],
				(check) => check.updateIfOpen(4, output, { status: "in_progress", detailsUrl: "https://example.com/d" }),
			);
			const plain = yield* drive([patched], (check) =>
				check.update(4, output, { status: "in_progress", detailsUrl: "https://example.com/d" }),
			);
			assert.isTrue(value.updated);
			assert.strictEqual(value.run.status, "in_progress");
			assert.deepStrictEqual(
				script.calls.map((call) => call.method),
				["GET", "PATCH"],
			);
			const sent = JSON.parse(script.calls[1]?.body ?? "{}");
			const expected = JSON.parse(plain.script.calls[0]?.body ?? "{}");
			// started_at comes from Clock and is the same under TestClock.
			assert.deepStrictEqual(sent, expected);
			assert.strictEqual(sent.status, "in_progress");
		}),
	);

	it.effect("answers a reopened run when the completion landed between the read and the PATCH", () =>
		Effect.gen(function* () {
			// What GitHub was seen to answer on 2026-12-18: the status applied, the conclusion kept.
			const { value } = yield* drive(
				[
					{ status: 200, body: wireRun({ status: "in_progress", conclusion: null }) },
					{ status: 200, body: wireRun({ status: "in_progress", conclusion: "success" }) },
				],
				(check) => check.updateIfOpen(4, output, { status: "in_progress" }),
			);
			assert.isTrue(value.updated);
			assert.isTrue(value.run.reopened);
		}),
	);

	it("reopened is true only for an open run that carries a conclusion", () => {
		const run = (status: "queued" | "in_progress" | "completed", conclusion?: "success" | null) =>
			CheckRun.CheckRunRef.make({
				id: 1,
				name: "n",
				url: "",
				status,
				...(conclusion === undefined ? {} : { conclusion }),
			});
		assert.isTrue(run("in_progress", "success").reopened);
		assert.isTrue(run("queued", "success").reopened);
		assert.isFalse(run("completed", "success").reopened);
		assert.isFalse(run("in_progress", null).reopened);
		assert.isFalse(run("in_progress").reopened);
	});

	it.effect("retries a 404 on the read, as the PATCH does", () =>
		Effect.gen(function* () {
			const fiber = yield* Effect.forkChild(
				drive(
					[
						{ status: 404, body: { message: "Not Found" } },
						{ status: 200, body: wireRun({ status: "in_progress", conclusion: null }) },
						{ status: 200, body: wireRun({ status: "in_progress", conclusion: null }) },
					],
					(check) => check.updateIfOpen(4),
				),
			);
			yield* TestClock.adjust(Duration.seconds(2));
			const { value, script } = yield* Fiber.join(fiber);
			assert.isTrue(value.updated);
			assert.deepStrictEqual(
				script.calls.map((call) => call.method),
				["GET", "GET", "PATCH"],
			);
		}),
	);
});

describe("CheckRunAction", () => {
	const fits = { label: "l".repeat(20), description: "d".repeat(40), identifier: "i".repeat(20) };
	const decode = Schema.decodeUnknownExit(CheckRun.Action);

	it("accepts every field at its limit", () => {
		assert.deepStrictEqual({ ...CheckRun.Action.make(fits) }, fits);
		assert.isTrue(Exit.isSuccess(decode(fits)));
	});

	for (const [field, limit] of [
		["label", 20],
		["description", 40],
		["identifier", 20],
	] as const) {
		it(`refuses a ${field} of ${limit + 1} characters`, () => {
			const long = { ...fits, [field]: "x".repeat(limit + 1) };
			assert.throws(() => CheckRun.Action.make(long));
			assert.isTrue(Exit.isFailure(decode(long)));
		});
	}

	it("CheckRunActions accepts up to three and refuses four", () => {
		const list = Schema.decodeUnknownExit(CheckRun.Actions);
		for (const count of [0, 1, 2, 3]) assert.isTrue(Exit.isSuccess(list(Array(count).fill(fits))), `${count}`);
		assert.isTrue(Exit.isFailure(list(Array(4).fill(fits))));
	});
});

describe("CheckRun actions", () => {
	const wire = (identifier: string) => ({
		label: `Run ${identifier}`,
		description: `Run ${identifier} again`,
		identifier,
	});
	const [a, b, c] = [wire("a"), wire("b"), wire("c")];
	const three = [CheckRun.Action.make(a), CheckRun.Action.make(b), CheckRun.Action.make(c)] as const;
	const open = { status: 200, body: wireRun({ status: "in_progress", conclusion: null }) };

	/** Every member that takes the option, called with it or without. */
	const members: Record<
		string,
		(
			check: CheckRun.CheckRun["Service"],
			options?: { readonly actions: CheckRun.Actions },
		) => Effect.Effect<unknown, unknown, Repo.Repo>
	> = {
		create: (check, options) => check.create("lint", "abc", options),
		update: (check, options) => check.update(4, undefined, options),
		updateIfOpen: (check, options) => check.updateIfOpen(4, undefined, options),
		complete: (check, options) => check.complete(4, "failure", undefined, options),
		withCheckRun: (check, options) =>
			check.withCheckRun("lint", "abc", (_id, conclude) => conclude("failure", undefined, options)),
	};

	for (const [name, call] of Object.entries(members)) {
		/** The body of the last request: the write, for the members that send another first. */
		const sent = (options?: { readonly actions: CheckRun.Actions }) =>
			Effect.map(
				drive(name === "updateIfOpen" || name === "withCheckRun" ? [open, open] : [open], (check) =>
					call(check, options),
				),
				({ script }) => JSON.parse(script.calls.at(-1)?.body || "{}"),
			);

		it.effect(`${name} sends the actions as given`, () =>
			Effect.gen(function* () {
				assert.deepStrictEqual((yield* sent({ actions: three })).actions, [a, b, c]);
			}),
		);

		it.effect(`${name} sends an empty list as given, and no key when omitted`, () =>
			Effect.gen(function* () {
				assert.deepStrictEqual((yield* sent({ actions: [] })).actions, []);
				assert.notProperty(yield* sent(), "actions");
			}),
		);
	}
});
