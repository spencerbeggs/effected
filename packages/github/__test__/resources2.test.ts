import { assert, describe, it } from "@effect/vitest";
import { Duration, Effect, Exit, Fiber, Latch, Layer, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import * as Attestation from "../src/Attestation.js";
import * as CheckRun from "../src/CheckRun.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GitHubIssue from "../src/GitHubIssue.js";
import * as GitHubRelease from "../src/GitHubRelease.js";
import type * as GraphQL from "../src/GraphQL.js";
import * as PageOptions from "../src/PageOptions.js";
import * as PullRequest from "../src/PullRequest.js";
import * as PullRequestComment from "../src/PullRequestComment.js";
import * as Repo from "../src/Repo.js";
import { GitHubFixtures } from "../src/testing.js";
import * as WorkflowDispatch from "../src/WorkflowDispatch.js";
import type { Reply } from "./fixtures.js";
import { linkNext } from "./fixtures.js";
import { REPO, defectMessage, harness } from "./harness.js";

const drive = <I, S, A, E>(
	replies: ReadonlyArray<Reply>,
	service: { readonly layer: Layer.Layer<I, never, GitHubClient.GitHubClient> },
	tag: Effect.Effect<S, never, I>,
	use: (resource: S) => Effect.Effect<A, E, Repo.Repo>,
	options: { readonly apiVersion?: string } = {},
) =>
	Effect.gen(function* () {
		const { script, base } = harness(replies, options);
		const value = yield* Effect.provide(Effect.flatMap(tag, use), service.layer.pipe(Layer.provideMerge(base)));
		return { value, script };
	});

describe("CheckRunOutput byte budgeting", () => {
	it("leaves an output that fits alone", () => {
		const output = CheckRun.Output.make({ title: "t", summary: "short" });
		assert.strictEqual(output.truncated().summary, "short");
	});

	it("cuts a summary that exceeds the byte budget", () => {
		const output = CheckRun.Output.make({ title: "t", summary: "a".repeat(70_000) });
		const cut = output.truncated().summary;
		assert.isAtMost(Buffer.byteLength(cut, "utf8"), CheckRun.LIMIT_BYTES);
		assert.isTrue(cut.endsWith(CheckRun.TRUNCATION_NOTICE));
	});

	it("counts BYTES, not characters", () => {
		// 30k emoji is 30k characters and 120k bytes. A character-count check
		// passes this and the request comes back 422.
		const summary = "🦋".repeat(30_000);
		assert.isBelow(summary.length, CheckRun.LIMIT_BYTES, "under the limit by characters");
		assert.isAbove(Buffer.byteLength(summary, "utf8"), CheckRun.LIMIT_BYTES, "over it by bytes");
		const cut = CheckRun.Output.make({ title: "t", summary }).truncated().summary;
		assert.isAtMost(Buffer.byteLength(cut, "utf8"), CheckRun.LIMIT_BYTES);
	});

	it("leaves no broken code point behind", () => {
		const cut = CheckRun.Output.make({ title: "t", summary: "🦋".repeat(30_000) }).truncated().summary;
		assert.notInclude(cut.slice(0, -CheckRun.TRUNCATION_NOTICE.length), "�");
	});

	// The pre-TextEncoder implementation, kept here as the oracle the portable
	// one must match byte for byte. Tests may use Node's Buffer; src may not.
	const bufferCap = (value: string): string => {
		if (Buffer.byteLength(value, "utf8") <= CheckRun.LIMIT_BYTES) return value;
		const budget = CheckRun.LIMIT_BYTES - Buffer.byteLength(CheckRun.TRUNCATION_NOTICE, "utf8");
		let cut = Buffer.from(value, "utf8").subarray(0, budget).toString("utf8");
		while (cut.endsWith("�")) cut = cut.slice(0, -1);
		return `${cut}${CheckRun.TRUNCATION_NOTICE}`;
	};
	const budget = CheckRun.LIMIT_BYTES - new TextEncoder().encode(CheckRun.TRUNCATION_NOTICE).length;

	for (const [label, character, offset] of [
		["a three-byte CJK character", "中", 1],
		["a three-byte CJK character, one byte later", "中", 2],
		["a four-byte emoji", "🦋", 1],
		["a four-byte emoji, two bytes later", "🦋", 3],
	] as const) {
		it(`cuts cleanly when the budget lands inside ${label}`, () => {
			// `offset` bytes of the first multi-byte character fit; the rest do not.
			const summary = `${"a".repeat(budget - offset)}${character.repeat(200)}`;
			assert.isAbove(new TextEncoder().encode(summary).length, CheckRun.LIMIT_BYTES, "control: it must be cut");
			const cut = CheckRun.Output.make({ title: "t", summary }).truncated().summary;
			const bytes = new TextEncoder().encode(cut);
			assert.isAtMost(bytes.length, CheckRun.LIMIT_BYTES);
			assert.strictEqual(new TextDecoder("utf-8", { fatal: true }).decode(bytes), cut, "valid UTF-8");
			assert.notInclude(cut, "�", "no replacement character at the cut");
			assert.strictEqual(cut, `${"a".repeat(budget - offset)}${CheckRun.TRUNCATION_NOTICE}`);
			assert.strictEqual(cut, bufferCap(summary), "byte-identical to the Buffer implementation");
		});
	}

	it("matches the Buffer implementation for ASCII, a leading BOM and mixed text", () => {
		for (const summary of [
			"short",
			"a".repeat(70_000),
			`﻿${"b".repeat(70_000)}`,
			"│ ✅ 中文 🦋 ".repeat(8_000),
			`${"x".repeat(budget - 1)}\uD800${"y".repeat(10)}`,
		]) {
			assert.strictEqual(CheckRun.Output.make({ title: "t", summary }).truncated().summary, bufferCap(summary));
		}
	});

	it("caps text as well as summary", () => {
		const output = CheckRun.Output.make({ title: "t", summary: "s", text: "b".repeat(70_000) });
		assert.isAtMost(Buffer.byteLength(output.truncated().text ?? "", "utf8"), CheckRun.LIMIT_BYTES);
	});

	it("drops annotations past GitHub's per-request cap", () => {
		const annotations = Array.from({ length: 80 }, (_, index) =>
			CheckRun.Annotation.make({ path: `f${index}`, startLine: 1, endLine: 1, level: "warning", message: "m" }),
		);
		const output = CheckRun.Output.make({ title: "t", summary: "s", annotations });
		assert.lengthOf(output.truncated().annotations ?? [], CheckRun.MAX_ANNOTATIONS);
	});
});

describe("CheckRun", () => {
	it.effect("sends a truncated output on the wire, not the raw one", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[{ status: 200, body: { id: 1, name: "n", status: "completed", html_url: "u" } }],
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.update(1, CheckRun.Output.make({ title: "t", summary: "x".repeat(70_000) })),
			);
			const body = JSON.parse(script.calls[0]?.body ?? "{}");
			assert.isAtMost(Buffer.byteLength(body.output.summary, "utf8"), CheckRun.LIMIT_BYTES);
		}),
	);

	it.effect("withCheckRun completes the run on success", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
					{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
				],
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.withCheckRun("build", "sha", (id) => Effect.succeed(id * 2)),
			);
			assert.strictEqual(value, 14);
			assert.strictEqual(JSON.parse(script.calls[1]?.body ?? "{}").conclusion, "success");
		}),
	);

	it.effect("withCheckRun completes it as a failure and re-fails", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
				{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
			]);
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(CheckRun.CheckRun, (check) =>
						check.withCheckRun("build", "sha", () => Effect.fail("boom" as const)),
					),
					CheckRun.layer.pipe(Layer.provideMerge(base)),
				),
			);
			assert.strictEqual(error, "boom");
			assert.strictEqual(JSON.parse(script.calls[1]?.body ?? "{}").conclusion, "failure");
		}),
	);

	it.effect("withCheckRun concludes as cancelled when `use` is interrupted", () =>
		Effect.gen(function* () {
			// A check run left `in_progress` is never reaped by GitHub: it blocks
			// branch protection until someone deletes it by hand. So the finalizer
			// has to be exit-aware, not a `tap`/`tapError` pair — those fire on
			// success and typed failure only, and an interrupted job (a cancelled
			// workflow, a timeout, a failing sibling in a race) hits neither.
			const { script, base } = harness([
				{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
				{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
			]);
			const started = yield* Latch.make();
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.flatMap(CheckRun.CheckRun, (check) =>
						// Open the latch from INSIDE `use`, so the interrupt below cannot
						// land before the run has been created — otherwise the test could
						// pass by never having started one.
						check.withCheckRun("build", "sha", () => Effect.flatMap(started.open, () => Effect.never)),
					),
					CheckRun.layer.pipe(Layer.provideMerge(base)),
				),
			);
			yield* started.await;
			yield* Fiber.interrupt(fiber);

			assert.lengthOf(script.calls, 2, "the run was concluded rather than left in_progress");
			const body = JSON.parse(script.calls[1]?.body ?? "{}");
			assert.strictEqual(body.conclusion, "cancelled");
			assert.strictEqual(body.status, "completed");
		}),
	);

	it.effect("an explicit conclusion replaces the success default", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
				{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
			]);
			const value = yield* Effect.provide(
				Effect.flatMap(CheckRun.CheckRun, (check) =>
					check.withCheckRun("build", "sha", (id, conclude) =>
						Effect.gen(function* () {
							// The shape a findings-derived conclusion takes: the work computes
							// the verdict, then hands it to the bracket.
							yield* conclude("neutral");
							return id * 2;
						}),
					),
				),
				CheckRun.layer.pipe(Layer.provideMerge(base)),
			);
			assert.strictEqual(value, 14, "`use`'s own value is untouched by concluding");
			assert.lengthOf(script.calls, 2, "concluded exactly once — recorded, then written by the finalizer");
			assert.strictEqual(JSON.parse(script.calls[1]?.body ?? "{}").conclusion, "neutral");
		}),
	);

	it.effect("an explicit conclusion carries its own output", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
				{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
			]);
			yield* Effect.provide(
				Effect.flatMap(CheckRun.CheckRun, (check) =>
					check.withCheckRun("build", "sha", (_id, conclude) =>
						conclude(
							"action_required",
							CheckRun.Output.make({ title: "Needs a maintainer", summary: "Two advisory warnings." }),
						),
					),
				),
				CheckRun.layer.pipe(Layer.provideMerge(base)),
			);
			const body = JSON.parse(script.calls[1]?.body ?? "{}");
			assert.strictEqual(body.conclusion, "action_required");
			assert.strictEqual(body.output.title, "Needs a maintainer");
			assert.strictEqual(body.output.summary, "Two advisory warnings.");
		}),
	);

	it.effect("an explicit conclusion wins over the FAILURE default", () =>
		Effect.gen(function* () {
			// Precedence on the failure path: the work decided the run was skipped,
			// then failed for an unrelated reason. "skipped" is the verdict about the
			// check; the failure is the verdict about the program.
			const { script, base } = harness([
				{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
				{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
			]);
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(CheckRun.CheckRun, (check) =>
						check.withCheckRun("build", "sha", (_id, conclude) =>
							Effect.flatMap(conclude("skipped"), () => Effect.fail("boom" as const)),
						),
					),
					CheckRun.layer.pipe(Layer.provideMerge(base)),
				),
			);
			assert.strictEqual(error, "boom", "the failure still propagates");
			assert.strictEqual(JSON.parse(script.calls[1]?.body ?? "{}").conclusion, "skipped");
		}),
	);

	it.effect("an explicit conclusion wins over the CANCELLED default", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
				{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
			]);
			const started = yield* Latch.make();
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.flatMap(CheckRun.CheckRun, (check) =>
						check.withCheckRun("build", "sha", (_id, conclude) =>
							Effect.gen(function* () {
								// A watchdog that has already decided the run timed out, then
								// waits to be torn down. The interrupt must not overwrite it.
								yield* conclude("timed_out");
								yield* started.open;
								return yield* Effect.never;
							}),
						),
					),
					CheckRun.layer.pipe(Layer.provideMerge(base)),
				),
			);
			yield* started.await;
			yield* Fiber.interrupt(fiber);
			assert.strictEqual(JSON.parse(script.calls[1]?.body ?? "{}").conclusion, "timed_out");
		}),
	);

	it.effect("the last conclusion recorded is the one written", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
				{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
			]);
			yield* Effect.provide(
				Effect.flatMap(CheckRun.CheckRun, (check) =>
					check.withCheckRun("build", "sha", (_id, conclude) =>
						Effect.flatMap(conclude("neutral"), () => conclude("failure")),
					),
				),
				CheckRun.layer.pipe(Layer.provideMerge(base)),
			);
			assert.lengthOf(script.calls, 2, "two conclude calls still produce ONE completion");
			assert.strictEqual(JSON.parse(script.calls[1]?.body ?? "{}").conclusion, "failure");
		}),
	);

	it.effect("a defect in `use` still concludes the run", () =>
		Effect.gen(function* () {
			// `tapError` fires on the typed error channel only, so a defect used to
			// leave the run open exactly as an interrupt did.
			const { script, base } = harness([
				{ status: 201, body: { id: 7, name: "n", status: "in_progress", html_url: "u" } },
				{ status: 200, body: { id: 7, name: "n", status: "completed", html_url: "u" } },
			]);
			const exit = yield* Effect.exit(
				Effect.provide(
					Effect.flatMap(CheckRun.CheckRun, (check) =>
						check.withCheckRun("build", "sha", () => Effect.die(new Error("kaboom"))),
					),
					CheckRun.layer.pipe(Layer.provideMerge(base)),
				),
			);
			assert.isTrue(Exit.isFailure(exit));
			assert.strictEqual(JSON.parse(script.calls[1]?.body ?? "{}").conclusion, "failure");
		}),
	);
});

describe("CommentMarker", () => {
	it("renders an HTML comment nobody sees", () => {
		assert.strictEqual(
			PullRequestComment.CommentMarker.make({ namespace: "acme", key: "release" }).html,
			"<!-- acme:release -->",
		);
	});

	it("matches only its own marker", () => {
		const marker = PullRequestComment.CommentMarker.make({ namespace: "acme", key: "release" });
		assert.isTrue(marker.matches("hello\n\n<!-- acme:release -->"));
		assert.isFalse(marker.matches("hello\n\n<!-- acme:other -->"));
	});

	it("needs no client, no layer and no vendor name baked into the library", () => {
		assert.strictEqual(
			PullRequestComment.CommentMarker.make({ namespace: "anyone", key: "k" }).html,
			"<!-- anyone:k -->",
		);
	});
});

describe("PullRequestComment", () => {
	const comment = (id: number, body: string) => ({ id, body, html_url: `https://x/${id}` });
	const marker = PullRequestComment.CommentMarker.make({ namespace: "acme", key: "release" });

	it.effect("find PAGINATES, so a busy pull request does not lose the marker", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{
						status: 200,
						body: [comment(1, "chatter"), comment(2, "more")],
						headers: linkNext("https://api.github.com/repositories/1/issues/5/comments?page=2"),
					},
					{ status: 200, body: [comment(3, `sticky\n\n${marker.html}`)] },
				],
				PullRequestComment,
				PullRequestComment.PullRequestComment,
				(comments) => comments.find(5, marker),
			);
			// The version this replaces read one page of 100 and stopped.
			assert.strictEqual(Option.getOrThrow(value).id, 3);
			assert.strictEqual(script.count(), 2);
		}),
	);

	it.effect("upsert posts when there is nothing marked yet", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[
					{ status: 200, body: [] },
					{ status: 201, body: comment(9, "x") },
				],
				PullRequestComment,
				PullRequestComment.PullRequestComment,
				(comments) => comments.upsert(5, marker, "the body"),
			);
			assert.strictEqual(script.calls[1]?.method, "POST");
			assert.include(JSON.parse(script.calls[1]?.body ?? "{}").body, marker.html);
		}),
	);

	it.effect("upsert edits the marked comment when there is one", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[
					{ status: 200, body: [comment(9, `old\n\n${marker.html}`)] },
					{ status: 200, body: comment(9, "new") },
				],
				PullRequestComment,
				PullRequestComment.PullRequestComment,
				(comments) => comments.upsert(5, marker, "the body"),
			);
			assert.strictEqual(script.calls[1]?.method, "PATCH");
			assert.include(script.calls[1]?.path ?? "", "/issues/comments/9");
		}),
	);
});

describe("PullRequest", () => {
	const pull = (number: number, extra: Record<string, unknown> = {}) => ({
		number,
		node_id: `PR_${number}`,
		html_url: `https://x/${number}`,
		title: `pr ${number}`,
		state: "open",
		head: { ref: "feature", sha: "feature-sha", repo: { id: 1, name: "repo", owner: { login: "owner" } } },
		base: { ref: "main", sha: "base-sha", repo: { id: 1, name: "repo", owner: { login: "owner" } } },
		user: { login: "octocat" },
		draft: false,
		merged: false,
		merged_at: null,
		...extra,
	});

	it.effect("listAssociatedWithCommit answers the question it is named for", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: [pull(12, { merged_at: "2026-01-01T00:00:00Z", state: "closed" })] }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.listAssociatedWithCommit("abc123"),
			);
			assert.strictEqual(value[0]?.number, 12);
			assert.isTrue(Option.isSome(value[0]?.mergedAt ?? Option.none()));
			assert.include(script.calls[0]?.path ?? "", "/commits/abc123/pulls");
		}),
	);

	it.effect("carries the prior description — the carry-through read (effected#373)", () =>
		Effect.gen(function* () {
			// Marker-based PR-body management takes the PRIOR body as input; this
			// is the read path that makes `upsert(existing, managed)` possible.
			const { value } = yield* drive(
				[{ status: 200, body: pull(4, { body: "prior description" }) }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.get(4),
			);
			assert.strictEqual(value.body, "prior description");

			// And through `list`, which shares the projection.
			const { value: listed } = yield* drive(
				[{ status: 200, body: [pull(4, { body: "prior description" })] }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.list(),
			);
			assert.strictEqual(listed[0]?.body, "prior description");
		}),
	);

	it.effect("a null description projects as absent, not as a value", () =>
		Effect.gen(function* () {
			// GitHub sends `body: null` for an empty description; the projection
			// omits the optionalKey rather than inventing "".
			const { value } = yield* drive(
				[{ status: 200, body: pull(5, { body: null }) }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.get(5),
			);
			assert.isUndefined(value.body);
		}),
	);

	// `nodes(ids:)` answers positionally; the ids name the request order only.
	const nodes = (entries: ReadonlyArray<readonly [string, string | null]>) => ({
		status: 200,
		body: { data: { nodes: entries.map(([, oid]) => ({ mergeCommit: oid === null ? null : { oid } })) } },
	});

	it.effect("with mergeCommits, a merged pull request's mergeCommitSha comes from GraphQL mergeCommit.oid", () =>
		Effect.gen(function* () {
			// api-version 2026-03-10 removed merge_commit_sha from the REST object.
			// The field is an optionalKey, so without the GraphQL read it would
			// decode clean as always-absent (effected#364).
			const { value, script } = yield* drive(
				[
					{ status: 200, body: pull(7, { state: "closed", merged: true, merged_at: "2026-01-01T00:00:00Z" }) },
					nodes([["PR_7", "merge-sha-7"]]),
				],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.get(7, { mergeCommits: true }),
			);
			assert.strictEqual(value.mergeCommitSha, "merge-sha-7");
			assert.strictEqual(script.count(), 2);
			assert.strictEqual(script.calls[1]?.path, "/graphql");
			const sent = JSON.parse(script.calls[1]?.body ?? "{}");
			assert.include(sent.query, "mergeCommit");
			assert.deepStrictEqual(sent.variables, { ids: ["PR_7"] });
		}),
	);

	it.effect("get without mergeCommits makes no GraphQL request for a merged pull request", () =>
		Effect.gen(function* () {
			// The fill is opt-in: the second reply is never consumed without the option.
			const replies = [
				{ status: 200, body: pull(7, { state: "closed", merged: true, merged_at: "2026-01-01T00:00:00Z" }) },
				nodes([["PR_7", "merge-sha-7"]]),
			];
			const bare = yield* drive(replies, PullRequest, PullRequest.PullRequest, (pulls) => pulls.get(7));
			assert.isTrue(bare.value.merged);
			assert.isUndefined(bare.value.mergeCommitSha);
			assert.strictEqual(bare.script.count(), 1);
			assert.isFalse(bare.script.calls.some((call) => call.path === "/graphql"));

			const explicit = yield* drive(replies, PullRequest, PullRequest.PullRequest, (pulls) =>
				pulls.get(7, { mergeCommits: false }),
			);
			assert.strictEqual(explicit.script.count(), 1);

			const filled = yield* drive(replies, PullRequest, PullRequest.PullRequest, (pulls) =>
				pulls.get(7, { mergeCommits: true }),
			);
			assert.strictEqual(filled.value.mergeCommitSha, "merge-sha-7");
			assert.strictEqual(filled.script.count(), 2);
			assert.strictEqual(filled.script.calls[1]?.path, "/graphql");
		}),
	);

	it.effect("update fills mergeCommitSha only with mergeCommits", () =>
		Effect.gen(function* () {
			const replies = [
				{ status: 200, body: pull(7, { state: "closed", merged: true, merged_at: "2026-01-01T00:00:00Z" }) },
				nodes([["PR_7", "merge-sha-7"]]),
			];
			const bare = yield* drive(replies, PullRequest, PullRequest.PullRequest, (pulls) =>
				pulls.update(7, { title: "t" }),
			);
			assert.isUndefined(bare.value.mergeCommitSha);
			assert.strictEqual(bare.script.count(), 1);

			const filled = yield* drive(replies, PullRequest, PullRequest.PullRequest, (pulls) =>
				pulls.update(7, { title: "t" }, { mergeCommits: true }),
			);
			assert.strictEqual(filled.value.mergeCommitSha, "merge-sha-7");
			assert.strictEqual(filled.script.count(), 2);
		}),
	);

	it.effect("an unmerged pull request has no mergeCommitSha and costs no GraphQL read", () =>
		Effect.gen(function* () {
			// An older api-version reports a speculative test-merge sha on an open
			// pull request; it is not a merge and must not be projected as one.
			const { value, script } = yield* drive(
				[{ status: 200, body: pull(3, { merge_commit_sha: "test-merge-sha" }) }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.get(3, { mergeCommits: true }),
			);
			assert.isUndefined(value.mergeCommitSha);
			assert.strictEqual(script.count(), 1);
		}),
	);

	it.effect("a REST merge_commit_sha on a merged pull request is used without a GraphQL read", () =>
		Effect.gen(function* () {
			// What a client pinned to an older api-version still receives.
			const { value, script } = yield* drive(
				[{ status: 200, body: pull(8, { merged: true, merged_at: "2026-01-01T00:00:00Z", merge_commit_sha: "rest" }) }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.get(8),
			);
			assert.strictEqual(value.mergeCommitSha, "rest");
			assert.strictEqual(script.count(), 1);
		}),
	);

	it.effect("a list without mergeCommits makes no GraphQL call and leaves mergeCommitSha absent", () =>
		Effect.gen(function* () {
			const merged = (n: number) => {
				const { merged: _drop, ...rest } = pull(n, { state: "closed", merged_at: "2026-01-01T00:00:00Z" });
				return rest;
			};
			const { value, script } = yield* drive(
				[{ status: 200, body: [merged(1), pull(2), merged(3)] }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.list({ state: "all" }),
			);
			assert.deepStrictEqual(
				value.map((p) => [p.number, p.merged, p.mergeCommitSha]),
				[
					[1, true, undefined],
					[2, false, undefined],
					[3, true, undefined],
				],
			);
			assert.strictEqual(script.count(), 1);

			const associated = yield* drive(
				[{ status: 200, body: [merged(4)] }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.listAssociatedWithCommit("abc123"),
			);
			assert.isUndefined(associated.value[0]?.mergeCommitSha);
			assert.strictEqual(associated.script.count(), 1);
		}),
	);

	it.effect("listAssociatedWithCommit resolves merge commits when asked", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{ status: 200, body: [pull(12, { merged: true, merged_at: "2026-01-01T00:00:00Z", state: "closed" })] },
					nodes([["PR_12", "sha-12"]]),
				],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.listAssociatedWithCommit("abc123", { mergeCommits: true }),
			);
			assert.strictEqual(value[0]?.mergeCommitSha, "sha-12");
			assert.strictEqual(script.count(), 2);
		}),
	);

	it.effect("250 merged pull requests resolve in 3 GraphQL calls, every oid joined to its own pull", () =>
		Effect.gen(function* () {
			const raws = Array.from({ length: 250 }, (_, i) =>
				pull(i + 1, { state: "closed", merged: true, merged_at: "2026-01-01T00:00:00Z" }),
			);
			const batches: Array<ReadonlyArray<string>> = [];
			let inFlight = 0;
			let peak = 0;
			// The fixture client pages the 250 for real; its graphql member is
			// replaced by one that answers each batch from its own ids, in order.
			const client = Layer.effect(
				GitHubClient.GitHubClient,
				Effect.map(GitHubClient.GitHubClient, (fixture) => ({
					...fixture,
					graphql: <A, V extends Record<string, unknown>>(document: GraphQL.Document<A, V>, variables: V) => {
						const ids: ReadonlyArray<string> = Array.isArray(variables.ids) ? variables.ids.map(String) : [];
						batches.push(ids);
						// Yield while "in flight" so a concurrent caller's other batches
						// start before this one answers; a sequential one never overlaps.
						return Effect.gen(function* () {
							inFlight += 1;
							peak = Math.max(peak, inFlight);
							yield* Effect.yieldNow;
							inFlight -= 1;
							return yield* Effect.orDie(
								document.decode({ nodes: ids.map((id) => ({ mergeCommit: { oid: `oid-${id}` } })) }),
							);
						});
					},
				})),
			).pipe(Layer.provide(GitHubFixtures.layer({ paginate: { "GET /repos/{owner}/{repo}/pulls": raws } })));
			const value = yield* Effect.provide(
				Effect.flatMap(PullRequest.PullRequest, (pulls) => pulls.list({ state: "closed", mergeCommits: true })),
				Layer.mergeAll(PullRequest.layer.pipe(Layer.provide(client)), Repo.layer(REPO)),
			);
			assert.deepStrictEqual(
				batches.map((batch) => batch.length),
				[100, 100, 50],
			);
			assert.strictEqual(peak, 3, "the three batches run concurrently");
			assert.lengthOf(value, 250);
			for (const p of value) assert.strictEqual(p.mergeCommitSha, `oid-PR_${p.number}`);
		}),
	);

	it.effect("an answer of the wrong length fails rather than mis-joining", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				drive(
					[
						{ status: 200, body: pull(7, { merged: true, merged_at: "2026-01-01T00:00:00Z" }) },
						{ status: 200, body: { data: { nodes: [] } } },
					],
					PullRequest,
					PullRequest.PullRequest,
					(pulls) => pulls.get(7, { mergeCommits: true }),
				),
			);
			if (error._tag !== "GitHubGraphQLError") return assert.fail(`expected GitHubGraphQLError, got ${error._tag}`);
			assert.strictEqual(error.kind, "decode");
		}),
	);

	it.effect("a list resolves every merged pull request in one batched GraphQL read", () =>
		Effect.gen(function* () {
			// The list endpoints answer pull-request-simple, which carries
			// merged_at but no `merged`, so merged_at is what decides.
			const merged = (n: number) => {
				const { merged: _drop, ...rest } = pull(n, { state: "closed", merged_at: "2026-01-01T00:00:00Z" });
				return rest;
			};
			const { value, script } = yield* drive(
				[
					{ status: 200, body: [merged(1), pull(2), merged(3)] },
					nodes([
						["PR_1", "sha-1"],
						["PR_3", "sha-3"],
					]),
				],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.list({ state: "all", mergeCommits: true }),
			);
			assert.deepStrictEqual(
				value.map((p) => [p.number, p.mergeCommitSha]),
				[
					[1, "sha-1"],
					[2, undefined],
					[3, "sha-3"],
				],
			);
			assert.strictEqual(script.count(), 2);
			assert.deepStrictEqual(JSON.parse(script.calls[1]?.body ?? "{}").variables, { ids: ["PR_1", "PR_3"] });
		}),
	);

	it.effect("a GraphQL failure fails the read rather than dropping the field", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				drive(
					[
						{ status: 200, body: pull(7, { merged: true, merged_at: "2026-01-01T00:00:00Z" }) },
						{ status: 200, body: { data: null, errors: [{ message: "boom", type: "INTERNAL" }] } },
					],
					PullRequest,
					PullRequest.PullRequest,
					(pulls) => pulls.get(7, { mergeCommits: true }),
				),
			);
			assert.strictEqual(error._tag, "GitHubGraphQLError");
		}),
	);

	it.effect("mergedAt is none for an open pull request", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: pull(1) }], PullRequest, PullRequest.PullRequest, (pulls) =>
				pulls.get(1),
			);
			assert.isTrue(Option.isNone(value.mergedAt));
			assert.isFalse(value.merged);
		}),
	);

	it.effect("carries the head and base shas alongside the branch names", () =>
		Effect.gen(function* () {
			// "Which commit did this branch from" is base.sha — routine, and it used
			// to need a raw route.
			const { value } = yield* drive([{ status: 200, body: pull(9) }], PullRequest, PullRequest.PullRequest, (pulls) =>
				pulls.get(9),
			);
			assert.strictEqual(value.head, "feature");
			assert.strictEqual(value.headSha, "feature-sha");
			assert.strictEqual(value.base, "main");
			assert.strictEqual(value.baseSha, "base-sha");
		}),
	);

	it.effect("listFiles carries the status, not the path alone", () =>
		Effect.gen(function* () {
			// The endpoint answers with the same `diff-entry` shape as the
			// single-commit read; projecting to the filename dropped the status and
			// pushed consumers to a raw route.
			const { value, script } = yield* drive(
				[
					{
						status: 200,
						body: [
							{ filename: "a.txt", status: "modified", additions: 1, deletions: 2 },
							{ filename: "new.txt", status: "renamed", additions: 0, deletions: 0, previous_filename: "old.txt" },
						],
					},
				],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.listFiles(7),
			);
			assert.deepStrictEqual(
				value.map((file) => file.path),
				["a.txt", "new.txt"],
			);
			assert.strictEqual(value[0]?.status, "modified");
			assert.strictEqual(value[1]?.status, "renamed");
			assert.strictEqual(value[1]?.previousPath, "old.txt");
			assert.include(script.calls[0]?.path ?? "", "/pulls/7/files");
		}),
	);

	it.effect("upsert opens one when none is open", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{ status: 200, body: [] },
					{ status: 201, body: pull(3) },
				],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.upsert({ title: "t", head: "feature", base: "main" }),
			);
			assert.isTrue(value.created);
			assert.strictEqual(script.calls[1]?.method, "POST");
		}),
	);

	it.effect("upsert updates the open one when there is one", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{ status: 200, body: [pull(3)] },
					{ status: 200, body: pull(3, { title: "t2" }) },
				],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.upsert({ title: "t2", head: "feature", base: "main" }),
			);
			assert.isFalse(value.created);
			assert.strictEqual(script.calls[1]?.method, "PATCH");
		}),
	);

	it.effect("upsert qualifies the head branch with the owner", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[
					{ status: 200, body: [] },
					{ status: 201, body: pull(3) },
				],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.upsert({ title: "t", head: "feature", base: "main" }),
			);
			assert.strictEqual(script.queryOf(0).get("head"), "acme:feature");
		}),
	);

	const info = PullRequest.Info.make({
		number: 3,
		nodeId: "PR_3",
		url: "https://x/3",
		title: "t",
		state: "open",
		head: "feature",
		headSha: "feature-sha",
		base: "main",
		baseSha: "base-sha",
		draft: false,
		merged: false,
		mergedAt: Option.none(),
	});

	it.effect("setAutoMerge is its own call, carrying the GraphQL merge method", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[{ status: 200, body: { data: {} } }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.setAutoMerge(info, "squash"),
			);
			const body = JSON.parse(script.calls[0]?.body ?? "{}");
			assert.include(body.query, "enablePullRequestAutoMerge");
			// GraphQL spells the methods in capitals; REST does not.
			assert.deepStrictEqual(body.variables, { pullRequestId: "PR_3", mergeMethod: "SQUASH" });
		}),
	);

	it.effect("setAutoMerge off sends the disable mutation", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[{ status: 200, body: { data: {} } }],
				PullRequest,
				PullRequest.PullRequest,
				(pulls) => pulls.setAutoMerge(info, "off"),
			);
			const body = JSON.parse(script.calls[0]?.body ?? "{}");
			assert.include(body.query, "disablePullRequestAutoMerge");
			assert.deepStrictEqual(body.variables, { pullRequestId: "PR_3" });
		}),
	);

	it.effect("a create that succeeds is not failed by auto-merge", () =>
		Effect.gen(function* () {
			// The previous surface fired auto-merge from an Effect.tap AFTER create,
			// so an auto-merge failure surfaced as if the create had failed.
			const { value } = yield* drive([{ status: 201, body: pull(4) }], PullRequest, PullRequest.PullRequest, (pulls) =>
				pulls.create({ title: "t", head: "feature", base: "main" }),
			);
			assert.strictEqual(value.number, 4);
		}),
	);
});

describe("GitHubIssue REST", () => {
	const issue = {
		number: 169,
		title: "close me",
		state: "open",
		labels: ["release", { name: "bug" }],
		html_url: "https://x/169",
		node_id: "I_169",
	};

	/**
	 * The default api-version (2022-11-28) is deprecated — sunset 2028-03-10 —
	 * and GitHub flags old-version calls to changed endpoints with a
	 * `Deprecation` header octokit prints to the consumer's console. The module
	 * pins the current version instead (effected#189); these assertions are on
	 * the wire, through the real octokit path, so dropping the header fails.
	 */
	const PINNED = "2026-03-10";

	it.effect("close sends state, state_reason and the pinned api-version", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[{ status: 200, body: { ...issue, state: "closed" } }],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.close(169, "not_planned"),
			);
			const call = script.calls[0];
			assert.strictEqual(call?.method, "PATCH");
			assert.strictEqual(call.path, "/repos/acme/widget/issues/169");
			assert.strictEqual(call.headers["x-github-api-version"], PINNED);
			const body = JSON.parse(call.body ?? "{}") as Record<string, unknown>;
			assert.strictEqual(body.state, "closed");
			assert.strictEqual(body.state_reason, "not_planned");
		}),
	);

	it.effect("close without a reason leaves state_reason out of the body", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[{ status: 200, body: { ...issue, state: "closed" } }],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.close(169),
			);
			const body = JSON.parse(script.calls[0]?.body ?? "{}") as Record<string, unknown>;
			assert.strictEqual(body.state, "closed");
			assert.notProperty(body, "state_reason");
			// The version header does not leak into the body as a parameter.
			assert.notProperty(body, "headers");
		}),
	);

	it.effect("get pins the api-version and normalizes the label union", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: issue }],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.get(169),
			);
			assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], PINNED);
			assert.deepStrictEqual([...value.labels], ["release", "bug"]);
			assert.strictEqual(value.nodeId, "I_169");
		}),
	);

	it.effect("comment pins the api-version and returns the new comment id", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 201, body: { id: 77 } }],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.comment(169, "done"),
			);
			assert.strictEqual(value, 77);
			const call = script.calls[0];
			assert.strictEqual(call?.method, "POST");
			assert.strictEqual(call.path, "/repos/acme/widget/issues/169/comments");
			assert.strictEqual(call.headers["x-github-api-version"], PINNED);
			assert.strictEqual((JSON.parse(call.body ?? "{}") as Record<string, unknown>).body, "done");
		}),
	);

	it.effect("list pins the api-version and forwards its page options", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: [issue] }],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) =>
					issues.list({
						state: "open",
						labels: ["release", "bug"],
						page: PageOptions.PageOptions.make({ perPage: 5 }),
					}),
			);
			assert.strictEqual(value.length, 1);
			assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], PINNED);
			assert.strictEqual(script.queryOf(0).get("per_page"), "5");
			assert.strictEqual(script.queryOf(0).get("state"), "open");
			assert.strictEqual(script.queryOf(0).get("labels"), "release,bug");
			// The header rode as a header, not as a query parameter.
			assert.isNull(script.queryOf(0).get("headers"));
		}),
	);
});

describe("GitHubIssue.commentOnce", () => {
	const marker = PullRequestComment.CommentMarker.make({ namespace: "acme", key: "once" });
	const comment = (id: number, body: string) => ({ id, body, html_url: `https://x/${id}` });

	it.effect("skips when the marker is already there — even on a later page", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{
						status: 200,
						body: [comment(1, "chatter"), comment(2, "more chatter")],
						headers: linkNext("https://api.github.com/repositories/1/issues/5/comments?page=2"),
					},
					{ status: 200, body: [comment(3, `already said\n\n${marker.html}`)] },
				],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.commentOnce(5, marker, "the body"),
			);
			// Found on page TWO: a single-page read would have posted a duplicate.
			assert.isFalse(value.wrote);
			assert.strictEqual(value.comment.id, 3);
			assert.strictEqual(script.count(), 2);
			// Create-or-skip, never edit: nothing was posted or patched.
			assert.isTrue(script.calls.every((call) => call.method === "GET"));
		}),
	);

	it.effect("creates with the marker appended exactly as upsert formats it", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{ status: 200, body: [comment(1, "unrelated chatter")] },
					{ status: 201, body: comment(9, `the body\n\n${marker.html}`) },
				],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.commentOnce(5, marker, "the body"),
			);
			assert.isTrue(value.wrote);
			assert.strictEqual(value.comment.id, 9);
			const post = script.calls[1];
			assert.strictEqual(post?.method, "POST");
			assert.strictEqual(post.path, "/repos/acme/widget/issues/5/comments");
			// The exact `upsert` spelling, so either member's comment is findable
			// by the other's marker check.
			const sent = (JSON.parse(post.body ?? "{}") as Record<string, unknown>).body;
			assert.strictEqual(sent, `the body\n\n${marker.html}`);
			// The pinned api-version rides on the read AND the write.
			for (const call of script.calls) {
				assert.strictEqual(call.headers["x-github-api-version"], "2026-03-10");
			}
		}),
	);

	it.effect("passes the client's GitHubError through untouched", () =>
		Effect.gen(function* () {
			const { base } = harness([{ status: 404, body: { message: "Not Found" } }]);
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.commentOnce(5, marker, "the body")),
					GitHubIssue.layer.pipe(Layer.provideMerge(base)),
				),
			);
			assert.strictEqual(error.kind, "notFound");
		}),
	);

	it.effect("makeTest dies when run on the unstubbed member, naming it", () =>
		Effect.gen(function* () {
			// Calling the member only builds the effect; the death is in its Exit.
			const effect = GitHubIssue.makeTest({}).commentOnce(1, marker, "x");
			const exit = yield* Effect.exit(Effect.provide(effect, Repo.layer(REPO)));
			assert.match(defectMessage(exit) ?? "", /GitHubIssue\.makeTest: commentOnce\(\) was called but not stubbed/);
		}),
	);
});

describe("GitHubIssue GraphQL documents", () => {
	it.effect("linkedIssues distinguishes human links from inferred ones", () =>
		Effect.gen(function* () {
			const node = (number: number) => ({
				id: `I_${number}`,
				number,
				title: `issue ${number}`,
				state: "OPEN",
				url: `https://x/${number}`,
			});
			const { value } = yield* drive(
				[
					{
						status: 200,
						body: {
							data: {
								repository: {
									pullRequest: {
										allLinked: { nodes: [node(1), node(2)], pageInfo: { hasNextPage: false } },
										manuallyLinked: { nodes: [node(2)], pageInfo: { hasNextPage: false } },
									},
								},
							},
						},
					},
				],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.linkedIssues(7),
			);
			// The field the whole owned document exists for.
			assert.isFalse(value.find((issue) => issue.number === 1)?.userLinked);
			assert.isTrue(value.find((issue) => issue.number === 2)?.userLinked);
		}),
	);

	it.effect("isCrossReferencedBy is the idempotence guard", () =>
		Effect.gen(function* () {
			const body = (number: number) => ({
				data: {
					repository: {
						issue: {
							timelineItems: {
								nodes: [
									{ source: { __typename: "PullRequest", number, repository: { nameWithOwner: "acme/widget" } } },
								],
								pageInfo: { hasNextPage: false, endCursor: null },
							},
						},
					},
				},
			});
			const { value } = yield* drive(
				[{ status: 200, body: body(42) }],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.isCrossReferencedBy(1, 42),
			);
			assert.isTrue(value);

			const { value: other } = yield* drive(
				[{ status: 200, body: body(41) }],
				GitHubIssue,
				GitHubIssue.GitHubIssue,
				(issues) => issues.isCrossReferencedBy(1, 42),
			);
			assert.isFalse(other);
		}),
	);
});

describe("GitHubRelease", () => {
	const release = {
		id: 5,
		tag_name: "v1.0.0",
		name: null,
		body: null,
		draft: false,
		prerelease: false,
		html_url: "https://x/5",
		upload_url: "https://uploads.github.com/x{?name,label}",
	};

	it.effect("coalesces GitHub's nulls for name and body", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[{ status: 200, body: release }],
				GitHubRelease,
				GitHubRelease.GitHubRelease,
				(releases) => releases.getByTag("v1.0.0"),
			);
			assert.strictEqual(value.name, "");
			assert.strictEqual(value.body, "");
		}),
	);

	it.effect("getByTagOption reads absence as none", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[{ status: 404, body: { message: "Not Found" } }],
				GitHubRelease,
				GitHubRelease.GitHubRelease,
				(releases) => releases.getByTagOption("v9.9.9"),
			);
			assert.isTrue(Option.isNone(value));
		}),
	);

	it.effect("uploadAsset goes to the uploads host with a content type", () =>
		Effect.gen(function* () {
			const info = GitHubRelease.Info.make({
				id: 5,
				tag: "v1.0.0",
				name: "",
				body: "",
				draft: false,
				prerelease: false,
				url: "https://x/5",
				uploadUrl: "https://uploads.github.com/x",
			});
			const { value, script } = yield* drive(
				[{ status: 201, body: { id: 9, name: "app.zip", browser_download_url: "https://d/9", size: 12 } }],
				GitHubRelease,
				GitHubRelease.GitHubRelease,
				(releases) => releases.uploadAsset(info, { name: "app.zip", data: "bytes", contentType: "application/zip" }),
			);
			assert.strictEqual(value.id, 9);
			assert.include(script.calls[0]?.url ?? "", "uploads.github.com");
			assert.strictEqual(script.calls[0]?.headers["content-type"], "application/zip");
			// The discriminating assertion is on the BUILT url, not the arguments:
			// this route is outside the generated map, so a `name` passed only as
			// a parameter is silently dropped by octokit — every upload then 400s
			// with "Invalid name for request" (live incident, 2026-07-26).
			assert.strictEqual(script.queryOf(0).get("name"), "app.zip");
			assert.isFalse(script.queryOf(0).has("label"));
			assert.notInclude(script.calls[0]?.url ?? "", "&");
		}),
	);

	it.effect("uploadAsset carries an optional display label as a second query parameter", () =>
		Effect.gen(function* () {
			const info = GitHubRelease.Info.make({
				id: 5,
				tag: "v1.0.0",
				name: "",
				body: "",
				draft: false,
				prerelease: false,
				url: "https://x/5",
				uploadUrl: "https://uploads.github.com/x",
			});
			const { script } = yield* drive(
				[{ status: 201, body: { id: 9, name: "app.zip", browser_download_url: "https://d/9", size: 12 } }],
				GitHubRelease,
				GitHubRelease.GitHubRelease,
				(releases) =>
					releases.uploadAsset(info, {
						name: "app.zip",
						data: "bytes",
						contentType: "application/zip",
						label: "Tarball (npm)",
					}),
			);
			assert.strictEqual(script.queryOf(0).get("name"), "app.zip");
			assert.strictEqual(script.queryOf(0).get("label"), "Tarball (npm)");
		}),
	);

	it.effect("listAssets forwards the caller's page budget", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[{ status: 200, body: [] }],
				GitHubRelease,
				GitHubRelease.GitHubRelease,
				(releases) => releases.listAssets(5, { page: PageOptions.PageOptions.make({ perPage: 7 }) }),
			);
			assert.strictEqual(script.queryOf(0).get("per_page"), "7");
		}),
	);
});

describe("WorkflowDispatch", () => {
	const run = (status: string, conclusion?: string) => ({
		status: 200,
		body: {
			workflow_runs: [
				{
					id: 1,
					status,
					html_url: "https://x/1",
					path: ".github/workflows/ci.yml",
					...(conclusion !== undefined ? { conclusion } : {}),
				},
			],
			total_count: 1,
		},
	});

	it.effect("polls until the run finishes, with no sentinel error", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 204 },
				run("queued"),
				run("in_progress"),
				run("completed", "success"),
			]);
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (workflows) =>
						workflows.dispatchAndWait("ci.yml", "main", {
							poll: { interval: Duration.seconds(1), timeout: Duration.seconds(30) },
						}),
					),
					WorkflowDispatch.layer.pipe(Layer.provideMerge(base)),
				),
			);
			yield* TestClock.adjust(Duration.seconds(10));
			const status = yield* Fiber.join(fiber);
			assert.strictEqual(status.conclusion, "success");
			assert.isTrue(status.isDone);
			assert.isAtLeast(script.count(), 4);
		}),
	);

	it.effect("fails typed when the run never finishes", () =>
		Effect.gen(function* () {
			const { base } = harness([{ status: 204 }, run("in_progress")]);
			const fiber = yield* Effect.forkChild(
				Effect.flip(
					Effect.provide(
						Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (workflows) =>
							workflows.dispatchAndWait("ci.yml", "main", {
								poll: { interval: Duration.seconds(1), timeout: Duration.seconds(3) },
							}),
						),
						WorkflowDispatch.layer.pipe(Layer.provideMerge(base)),
					),
				),
			);
			yield* TestClock.adjust(Duration.seconds(30));
			const error = yield* Fiber.join(fiber);
			assert.strictEqual(error._tag, "RunTimeoutError");
			assert.include(error.message, "was not seen to finish");
		}),
	);
});

describe("WorkflowDispatch.list", () => {
	const workflowsBody = (workflows: ReadonlyArray<Record<string, unknown>>) => ({
		status: 200,
		body: { total_count: workflows.length, workflows },
	});

	it.effect("reports every workflow, including disabled ones, without interpreting state", () =>
		Effect.gen(function* () {
			// State is reported, never filtered here. Whether a *disabled* workflow
			// counts for a given GitHub feature is that feature's server-side rule,
			// which this package cannot test — so it does not encode a guess about
			// it. A caller that cares filters on `state` itself.
			const { script, base } = harness([
				workflowsBody([
					{ id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
					{ id: 2, name: "Old", path: ".github/workflows/old.yml", state: "disabled_manually" },
				]),
			]);
			const workflows = yield* Effect.provide(
				Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (w) => w.list),
				WorkflowDispatch.layer.pipe(Layer.provideMerge(base)),
			);
			assert.deepStrictEqual(
				[...workflows],
				[
					{ id: 1, name: "CI", path: ".github/workflows/ci.yml", state: "active" },
					{ id: 2, name: "Old", path: ".github/workflows/old.yml", state: "disabled_manually" },
				],
			);
			assert.include(script.calls[0]?.url ?? "", "/actions/workflows");
		}),
	);

	it.effect("a repository with no workflows is an empty array, not a failure", () =>
		Effect.gen(function* () {
			// The case the reporting consumer actually hit: every repository they
			// ran against had zero workflows. Failing here would make "no
			// workflows" indistinguishable from "could not ask".
			const { base } = harness([workflowsBody([])]);
			const workflows = yield* Effect.provide(
				Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (w) => w.list),
				WorkflowDispatch.layer.pipe(Layer.provideMerge(base)),
			);
			assert.lengthOf(workflows, 0);
		}),
	);
});

describe("Attestation", () => {
	it.effect("reads a 404 as no attestations", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[{ status: 404, body: { message: "Not Found" } }],
				Attestation,
				Attestation.Attestation,
				(attestations) => attestations.listForSubject("abc"),
			);
			assert.deepStrictEqual(value, []);
		}),
	);

	it.effect("reads a 422 as no attestations too", () =>
		Effect.gen(function* () {
			// GitHub answers a digest it has never seen either way depending on path.
			const { value } = yield* drive(
				[{ status: 422, body: { message: "Validation Failed" } }],
				Attestation,
				Attestation.Attestation,
				(attestations) => attestations.listForSubject("abc"),
			);
			assert.deepStrictEqual(value, []);
		}),
	);

	it.effect("prefixes a bare hex digest", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[{ status: 200, body: { attestations: [] } }],
				Attestation,
				Attestation.Attestation,
				(attestations) => attestations.listForSubject("deadbeef"),
			);
			assert.include(script.calls[0]?.path ?? "", "sha256:deadbeef");
		}),
	);

	it.effect("projects entries to url and predicate type", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[
					{
						status: 200,
						body: {
							attestations: [{ id: 1, bundle_url: "https://b/1", predicate_type: "https://slsa.dev/provenance/v1" }],
						},
					},
				],
				Attestation,
				Attestation.Attestation,
				(attestations) => attestations.listForSubject("sha256:abc"),
			);
			assert.strictEqual(value[0]?.url, "https://b/1");
			assert.strictEqual(value[0]?.predicateType, "https://slsa.dev/provenance/v1");
		}),
	);
});

/** Drive a resource over a fixture client, recording every call it makes. */
const viaFixtures = <I, S, A, E>(
	fixtures: Omit<Parameters<typeof GitHubFixtures.layer>[0], "requested">,
	service: { readonly layer: Layer.Layer<I, never, GitHubClient.GitHubClient> },
	tag: Effect.Effect<S, never, I>,
	use: (resource: S) => Effect.Effect<A, E, Repo.Repo>,
) =>
	Effect.gen(function* () {
		const requested: Array<GitHubFixtures.RecordedCall> = [];
		const client = GitHubFixtures.layer({ ...fixtures, requested });
		const value = yield* Effect.provide(
			Effect.flatMap(tag, use),
			Layer.mergeAll(service.layer.pipe(Layer.provide(client)), Repo.layerFromSlug("o/r")),
		);
		return { value, requested };
	});

const CREATED = { id: 7, name: "lint", html_url: "https://x/7", status: "queued", external_id: "d1" };

describe("CheckRun create and update options", () => {
	it.effect("create sends status, external_id and details_url when given", () =>
		Effect.gen(function* () {
			const { value, requested } = yield* viaFixtures(
				{ request: { "POST /repos/{owner}/{repo}/check-runs": CREATED } },
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.create("lint", "abc", { status: "queued", externalId: "d1", detailsUrl: "https://ci/1" }),
			);
			const params = requested[0]?.params ?? {};
			assert.strictEqual(params.status, "queued");
			assert.strictEqual(params.external_id, "d1");
			assert.strictEqual(params.details_url, "https://ci/1");
			assert.isUndefined(params.started_at, "a queued run has not started");
			assert.strictEqual(value.externalId, "d1");
		}),
	);

	it.effect("create with no options still starts an in-progress run", () =>
		Effect.gen(function* () {
			const { requested } = yield* viaFixtures(
				{
					request: {
						"POST /repos/{owner}/{repo}/check-runs": { ...CREATED, external_id: null, status: "in_progress" },
					},
				},
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.create("lint", "abc"),
			);
			const params = requested[0]?.params ?? {};
			assert.strictEqual(params.status, "in_progress");
			assert.isString(params.started_at);
			assert.isFalse("external_id" in params);
			assert.isFalse("details_url" in params);
		}),
	);

	it.effect("stamps started_at and completed_at from Clock", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1_800_000_000_000);
			const { requested } = yield* viaFixtures(
				{
					request: {
						"POST /repos/{owner}/{repo}/check-runs": CREATED,
						"PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}": CREATED,
					},
				},
				CheckRun,
				CheckRun.CheckRun,
				(check) =>
					Effect.gen(function* () {
						yield* check.create("lint", "abc");
						yield* TestClock.adjust(Duration.minutes(2));
						yield* check.complete(7, "success");
					}),
			);
			assert.strictEqual(requested[0]?.params.started_at, new Date(1_800_000_000_000).toISOString());
			assert.strictEqual(requested[1]?.params.completed_at, new Date(1_800_000_120_000).toISOString());
		}),
	);

	it.effect("update to in_progress stamps started_at from Clock; other updates do not", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1_800_000_000_000);
			const { requested } = yield* viaFixtures(
				{
					request: {
						"POST /repos/{owner}/{repo}/check-runs": CREATED,
						"PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}": CREATED,
					},
				},
				CheckRun,
				CheckRun.CheckRun,
				(check) =>
					Effect.gen(function* () {
						yield* check.create("lint", "abc", { status: "queued" });
						yield* TestClock.adjust(Duration.minutes(3));
						yield* check.update(7, CheckRun.Output.make({ title: "t", summary: "s" }), { status: "in_progress" });
						yield* check.update(7, CheckRun.Output.make({ title: "t", summary: "s" }));
						yield* check.update(7, CheckRun.Output.make({ title: "t", summary: "s" }), { status: "queued" });
					}),
			);
			assert.isFalse("started_at" in (requested[0]?.params ?? {}), "a queued run has not started");
			assert.strictEqual(requested[1]?.params.started_at, new Date(1_800_000_180_000).toISOString());
			assert.isFalse("started_at" in (requested[2]?.params ?? {}), "an output-only update leaves started_at");
			assert.isFalse("started_at" in (requested[3]?.params ?? {}), "a queued update has not started");
		}),
	);

	it.effect("omits an empty externalId rather than sending one no lookup can find", () =>
		Effect.gen(function* () {
			const { requested } = yield* viaFixtures(
				{ request: { "POST /repos/{owner}/{repo}/check-runs": CREATED } },
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.create("lint", "abc", { externalId: "" }),
			);
			assert.isFalse("external_id" in (requested[0]?.params ?? {}));
		}),
	);

	it.effect("update sends a status and details_url alongside the output", () =>
		Effect.gen(function* () {
			const { requested } = yield* viaFixtures(
				{ request: { "PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}": CREATED } },
				CheckRun,
				CheckRun.CheckRun,
				(check) =>
					Effect.gen(function* () {
						yield* check.update(7, CheckRun.Output.make({ title: "t", summary: "s" }), {
							status: "in_progress",
							detailsUrl: "https://ci/2",
						});
						yield* check.update(7, CheckRun.Output.make({ title: "t", summary: "s" }));
					}),
			);
			assert.strictEqual(requested[0]?.params.status, "in_progress");
			assert.strictEqual(requested[0]?.params.details_url, "https://ci/2");
			assert.isFalse("status" in (requested[1]?.params ?? {}), "no options, no status change");
			assert.deepStrictEqual(requested[1]?.params.output, { title: "t", summary: "s" }, "an output still goes out");
		}),
	);

	it.effect("update with no output sends a status and details_url and no output key", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1_800_000_000_000);
			const { requested } = yield* viaFixtures(
				{ request: { "PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}": CREATED } },
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.update(7, undefined, { status: "in_progress", detailsUrl: "https://ci/3" }),
			);
			const params = requested[0]?.params ?? {};
			assert.isFalse("output" in params, "an omitted output sends no output key");
			assert.strictEqual(params.status, "in_progress");
			assert.strictEqual(params.details_url, "https://ci/3");
			assert.strictEqual(params.started_at, new Date(1_800_000_000_000).toISOString());
		}),
	);

	it.effect("update with neither output nor options still sends one PATCH that changes nothing", () =>
		Effect.gen(function* () {
			const { requested } = yield* viaFixtures(
				{ request: { "PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}": CREATED } },
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.update(7),
			);
			assert.lengthOf(requested, 1);
			assert.deepStrictEqual(requested[0]?.params, { owner: "o", repo: "r", check_run_id: 7 });
		}),
	);

	it.effect("complete sends details_url when given, keeping the Clock stamp and the byte cap", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1_800_000_000_000);
			const { requested } = yield* viaFixtures(
				{ request: { "PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}": CREATED } },
				CheckRun,
				CheckRun.CheckRun,
				(check) =>
					Effect.gen(function* () {
						yield* check.complete(7, "success", CheckRun.Output.make({ title: "t", summary: "x".repeat(70_000) }), {
							detailsUrl: "https://ci/run/9",
						});
						yield* check.complete(7, "failure", undefined, { detailsUrl: "https://ci/run/10" });
						yield* check.complete(7, "neutral");
					}),
			);
			const [withOutput, withoutOutput, plain] = requested.map((call) => call.params);
			assert.strictEqual(withOutput?.details_url, "https://ci/run/9");
			assert.strictEqual(withOutput?.completed_at, new Date(1_800_000_000_000).toISOString());
			assert.strictEqual(withOutput?.status, "completed");
			const summary = (withOutput?.output as { summary: string } | undefined)?.summary ?? "";
			assert.isAtMost(new TextEncoder().encode(summary).length, CheckRun.LIMIT_BYTES);
			assert.strictEqual(withoutOutput?.details_url, "https://ci/run/10");
			assert.isFalse("output" in (withoutOutput ?? {}));
			assert.isFalse("details_url" in (plain ?? {}), "no option, no details_url");
		}),
	);

	it.effect("decodes a response missing name into a typed decode failure", () =>
		Effect.gen(function* () {
			const { name: _name, ...nameless } = CREATED;
			const result = yield* Effect.result(
				viaFixtures(
					{
						request: {
							"GET /repos/{owner}/{repo}/check-runs/{check_run_id}": nameless,
							"POST /repos/{owner}/{repo}/check-runs": nameless,
						},
						paginate: { "GET /repos/{owner}/{repo}/commits/{ref}/check-runs": [nameless] },
					},
					CheckRun,
					CheckRun.CheckRun,
					(check) =>
						Effect.all([
							Effect.flip(check.get(7)),
							Effect.flip(check.create("lint", "abc")),
							Effect.flip(check.findByExternalId("abc", "lint", "d1")),
						]),
				),
			);
			assert.isTrue(Result.isSuccess(result), "every member fails typed rather than dying");
			if (Result.isSuccess(result)) {
				assert.deepStrictEqual(
					result.success.value.map((error) => [error.kind, error.operation]),
					[
						["decode", "CheckRun.get"],
						["decode", "CheckRun.create"],
						["decode", "CheckRun.findByExternalId"],
					],
				);
				for (const error of result.success.value) assert.instanceOf(error, GitHubError.GitHubError);
			}
		}),
	);
});

describe("CheckRun.findByExternalId", () => {
	const ROUTE = "GET /repos/{owner}/{repo}/commits/{ref}/check-runs";
	const runAt = (id: number, externalId: string | null) => ({
		id,
		name: "lint",
		html_url: `https://x/${id}`,
		status: "completed",
		external_id: externalId,
	});
	// 150 runs: the default page holds 100, so a match at the end is on page 2.
	const runs = [
		...Array.from({ length: 140 }, (_, index) => runAt(index + 1, `other-${index}`)),
		runAt(500, "wanted"),
		runAt(900, "wanted"),
		runAt(700, "wanted"),
		...Array.from({ length: 7 }, (_, index) => runAt(1000 + index, null)),
	];

	it.effect("pages to the newest run with the external id, filtered by check name", () =>
		Effect.gen(function* () {
			const { value, requested } = yield* viaFixtures(
				{ paginate: { [ROUTE]: runs } },
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.findByExternalId("abc", "lint", "wanted"),
			);
			assert.isTrue(Option.isSome(value));
			if (Option.isSome(value)) {
				assert.strictEqual(value.value.id, 900, "the newest by id, wherever it sits");
				assert.strictEqual(value.value.externalId, "wanted");
			}
			assert.strictEqual(requested[0]?.params.ref, "abc");
			assert.strictEqual(requested[0]?.params.check_name, "lint");
			// GitHub's default filter=latest returns only the newest run per name,
			// which would hide an older run carrying the wanted external id.
			assert.strictEqual(requested[0]?.params.filter, "all");
		}),
	);

	it.effect("is none when no run carries the external id", () =>
		Effect.gen(function* () {
			const { value } = yield* viaFixtures({ paginate: { [ROUTE]: runs } }, CheckRun, CheckRun.CheckRun, (check) =>
				check.findByExternalId("abc", "lint", "missing"),
			);
			assert.isTrue(Option.isNone(value));
		}),
	);

	it.effect("is none for an empty external id, without asking GitHub", () =>
		Effect.gen(function* () {
			const { value, requested } = yield* viaFixtures(
				{ paginate: { [ROUTE]: runs } },
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.findByExternalId("abc", "lint", ""),
			);
			assert.isTrue(Option.isNone(value));
			assert.lengthOf(requested, 0);
		}),
	);

	it.effect("decodes a null external_id as an absent externalId", () =>
		Effect.gen(function* () {
			const { value } = yield* viaFixtures(
				{ request: { "GET /repos/{owner}/{repo}/check-runs/{check_run_id}": runAt(3, null) } },
				CheckRun,
				CheckRun.CheckRun,
				(check) => check.get(3),
			);
			assert.isFalse("externalId" in value);
		}),
	);

	it.effect("makeTest names the new members when they are unstubbed", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				Effect.provide(CheckRun.makeTest().findByExternalId("a", "b", "c"), Repo.layer(REPO)),
			);
			assert.match(defectMessage(exit) ?? "", /findByExternalId\(\) was called but not stubbed/);
		}),
	);
});

describe("WorkflowDispatch.cancelRun", () => {
	const ROUTE = "POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel";

	it.effect("is cancelled on a 202", () =>
		Effect.gen(function* () {
			const { value, requested } = yield* viaFixtures(
				{ request: { [ROUTE]: {} } },
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.cancelRun(42),
			);
			assert.strictEqual(value, "cancelled");
			assert.strictEqual(requested[0]?.params.run_id, 42);
		}),
	);

	it.effect("is alreadyCompleted on a 409", () =>
		Effect.gen(function* () {
			const { value } = yield* viaFixtures(
				{
					request: {
						[ROUTE]: GitHubFixtures.makeRawFailure({
							status: 409,
							body: { message: "Cannot cancel a workflow run that is completed." },
						}),
					},
				},
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.cancelRun(42),
			);
			assert.strictEqual(value, "alreadyCompleted");
		}),
	);

	it.effect("fails notFound on a 404, and any other failure stays a GitHubError", () =>
		Effect.gen(function* () {
			for (const [status, kind] of [
				[404, "notFound"],
				[422, "rejected"],
			] as const) {
				const error = yield* Effect.flip(
					viaFixtures(
						{ request: { [ROUTE]: GitHubFixtures.makeRawFailure({ status, body: { message: "nope" } }) } },
						WorkflowDispatch,
						WorkflowDispatch.WorkflowDispatch,
						(w) => w.cancelRun(42),
					),
				);
				assert.strictEqual(error._tag, "GitHubError");
				if (error._tag === "GitHubError") assert.strictEqual(error.kind, kind, String(status));
			}
		}),
	);

	it.effect("makeTest names cancelRun when it is unstubbed", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(Effect.provide(WorkflowDispatch.makeTest().cancelRun(1), Repo.layer(REPO)));
			assert.match(defectMessage(exit) ?? "", /cancelRun\(\) was called but not stubbed/);
		}),
	);

	it.effect("makeTest holds a dying `list` rather than dying while the double is built", () =>
		Effect.gen(function* () {
			// A value member has no call to defer to: building the double must not
			// die, and running `list` must, naming it as read rather than called.
			const double = WorkflowDispatch.makeTest();
			const exit = yield* Effect.exit(Effect.provide(double.list, Repo.layer(REPO)));
			assert.match(defectMessage(exit) ?? "", /WorkflowDispatch\.makeTest: list was read but not stubbed/);
		}),
	);
});

describe("WorkflowDispatch.rerun", () => {
	const RERUN = "POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun";
	const RUN = "GET /repos/{owner}/{repo}/actions/runs/{run_id}";

	const runAt = (attempt: number | undefined, status: string) => ({
		id: 42,
		status,
		html_url: "https://x/42",
		...(status === "completed" ? { conclusion: "failure" } : {}),
		...(attempt !== undefined ? { run_attempt: attempt } : {}),
	});

	const refusal = (status: number) =>
		GitHubFixtures.makeRawFailure({ status, body: { message: "This workflow run cannot be re-run" } });

	const rerun = (
		request: Record<string, unknown>,
		options?: { readonly fromAttempt?: number },
	): Effect.Effect<
		{ value: "rerun" | "refused"; requested: Array<GitHubFixtures.RecordedCall> },
		GitHubError.GitHubError
	> =>
		viaFixtures({ request }, WorkflowDispatch, WorkflowDispatch.WorkflowDispatch, (w) => w.rerun(42, options)).pipe(
			// The harness parses a constant slug; that it parses is not under test.
			Effect.catchTag("InvalidRepoRefError", Effect.die),
		);

	it.effect("is rerun on a 201, without reading the run", () =>
		Effect.gen(function* () {
			const { value, requested } = yield* rerun({ [RERUN]: {} });
			assert.strictEqual(value, "rerun");
			assert.deepStrictEqual(
				requested.map((call) => call.route),
				[RERUN],
			);
			assert.strictEqual(requested[0]?.params.run_id, 42);
		}),
	);

	it.effect("is refused on a 409, a 422 and a 403 that is no rate limit, when the run was not re-run", () =>
		Effect.gen(function* () {
			for (const status of [409, 422, 403]) {
				const { value, requested } = yield* rerun({ [RERUN]: refusal(status), [RUN]: runAt(1, "completed") });
				assert.strictEqual(value, "refused", String(status));
				assert.deepStrictEqual(
					requested.map((call) => call.route),
					[RERUN, RUN],
					String(status),
				);
				assert.strictEqual(requested[1]?.params.run_id, 42);
			}
		}),
	);

	it.effect("is rerun on a refusal when the run shows a later attempt", () =>
		Effect.gen(function* () {
			for (const status of [409, 422, 403]) {
				const { value } = yield* rerun({ [RERUN]: refusal(status), [RUN]: runAt(2, "completed") });
				assert.strictEqual(value, "rerun", String(status));
			}
		}),
	);

	it.effect("is rerun on a refusal when the run has not finished", () =>
		Effect.gen(function* () {
			const { value } = yield* rerun({ [RERUN]: refusal(409), [RUN]: runAt(1, "in_progress") });
			assert.strictEqual(value, "rerun");
		}),
	);

	it.effect("with fromAttempt, compares the run's attempt with it and nothing else", () =>
		Effect.gen(function* () {
			for (const [attempt, status, fromAttempt, expected] of [
				// Re-run earlier, refused now: the default rule would say "rerun".
				[2, "completed", 2, "refused"],
				[3, "completed", 2, "rerun"],
				[3, "in_progress", 2, "rerun"],
				// Still running the attempt the caller saw: nothing new started.
				[1, "in_progress", 1, "refused"],
				[2, "queued", 1, "rerun"],
				// No attempt reported: never later.
				[undefined, "in_progress", 1, "refused"],
			] as const) {
				const { value } = yield* rerun({ [RERUN]: refusal(409), [RUN]: runAt(attempt, status) }, { fromAttempt });
				assert.strictEqual(value, expected, `attempt ${attempt} ${status} from ${fromAttempt}`);
			}
		}),
	);

	it.effect("fails retryably on a rate-limited 403 and a 429, without reading the run", () =>
		Effect.gen(function* () {
			for (const failure of [
				GitHubFixtures.makeRawFailure({
					status: 403,
					headers: { "retry-after": "30" },
					body: { message: "slow down" },
				}),
				GitHubFixtures.makeRawFailure({ status: 429, body: { message: "slow down" } }),
			]) {
				const requested: Array<GitHubFixtures.RecordedCall> = [];
				const error = yield* Effect.flip(
					Effect.provide(
						Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (w) => w.rerun(42)),
						Layer.mergeAll(
							WorkflowDispatch.layer.pipe(
								Layer.provide(
									GitHubFixtures.layer({
										request: { [RERUN]: failure, [RUN]: runAt(2, "completed") },
										requested,
									}),
								),
							),
							Repo.layer(REPO),
						),
					),
				);
				assert.strictEqual(error.kind, "rateLimited");
				assert.isTrue(error.retryable);
				assert.deepStrictEqual(
					requested.map((call) => call.route),
					[RERUN],
				);
			}
		}),
	);

	it.effect("fails retryably on a 500, and a 404 stays notFound", () =>
		Effect.gen(function* () {
			for (const [status, kind, retryable] of [
				[500, "transport", true],
				[404, "notFound", false],
				[401, "unauthorized", false],
			] as const) {
				const error = yield* Effect.flip(
					rerun({
						[RERUN]: GitHubFixtures.makeRawFailure({ status, body: { message: "nope" } }),
						[RUN]: runAt(2, "completed"),
					}),
				);
				assert.strictEqual(error.kind, kind, String(status));
				assert.strictEqual(error.retryable, retryable, String(status));
				assert.strictEqual(error.operation, RERUN);
			}
		}),
	);

	it.effect("fails with the read's error when the run cannot be read after a refusal", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				rerun({
					[RERUN]: refusal(409),
					[RUN]: GitHubFixtures.makeRawFailure({ status: 500, body: { message: "down" } }),
				}),
			);
			assert.strictEqual(error.kind, "transport");
			assert.strictEqual(error.operation, RUN);
		}),
	);

	it.effect("makeTest names rerun when it is unstubbed", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(Effect.provide(WorkflowDispatch.makeTest().rerun(1), Repo.layer(REPO)));
			assert.match(defectMessage(exit) ?? "", /rerun\(\) was called but not stubbed/);
		}),
	);
});

describe("WorkflowDispatch.runStatus", () => {
	const RUN = "GET /repos/{owner}/{repo}/actions/runs/{run_id}";

	it.effect("decodes runAttempt and triggeringActor from the run", () =>
		Effect.gen(function* () {
			const { value } = yield* viaFixtures(
				{
					request: {
						[RUN]: {
							id: 42,
							status: "completed",
							conclusion: "failure",
							html_url: "https://x/42",
							run_attempt: 2,
							triggering_actor: { login: "acme-app[bot]", id: 9 },
						},
					},
				},
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.runStatus(42),
			);
			assert.strictEqual(value.runAttempt, 2);
			assert.strictEqual(value.triggeringActor, "acme-app[bot]");
			assert.strictEqual(value.conclusion, "failure");
		}),
	);

	it.effect("leaves both absent when the run carries neither", () =>
		Effect.gen(function* () {
			for (const extra of [{}, { triggering_actor: null }]) {
				const { value } = yield* viaFixtures(
					{ request: { [RUN]: { id: 42, status: "queued", html_url: "https://x/42", ...extra } } },
					WorkflowDispatch,
					WorkflowDispatch.WorkflowDispatch,
					(w) => w.runStatus(42),
				);
				assert.strictEqual(value.id, 42);
				assert.isFalse("runAttempt" in value);
				assert.isFalse("triggeringActor" in value);
			}
		}),
	);
});

describe("WorkflowDispatch.dispatchWithRun", () => {
	const ROUTE = "POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches";
	const DETAILS = {
		workflow_run_id: 9001,
		run_url: "https://api.github.com/repos/acme/widget/actions/runs/9001",
		html_url: "https://github.com/acme/widget/actions/runs/9001",
	};

	it.effect("a 200 is Some run, and the request carries ref and inputs but no return_run_details", () =>
		Effect.gen(function* () {
			const { value, requested } = yield* viaFixtures(
				{ request: { [ROUTE]: DETAILS } },
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.dispatchWithRun("release.yml", "main", { dryRun: "false" }),
			);
			assert.isTrue(Option.isSome(value));
			if (Option.isSome(value)) {
				assert.strictEqual(value.value.runId, 9001);
				assert.strictEqual(value.value.runUrl, DETAILS.run_url);
				assert.strictEqual(value.value.htmlUrl, DETAILS.html_url);
			}
			assert.lengthOf(requested, 1);
			assert.strictEqual(requested[0]?.route, ROUTE);
			assert.strictEqual(requested[0]?.params.workflow_id, "release.yml");
			assert.strictEqual(requested[0]?.params.ref, "main");
			assert.deepStrictEqual(requested[0]?.params.inputs, { dryRun: "false" });
			// 2026-03-10 removed the request flag: the 200 with run details is
			// unconditional there.
			assert.notProperty(requested[0]?.params ?? {}, "return_run_details");
		}),
	);

	it.effect("sends the dispatch body through the real client, under the pinned api-version", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: DETAILS }],
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.dispatchWithRun("release.yml", "main", { dryRun: "false" }),
			);
			assert.isTrue(Option.isSome(value));
			assert.strictEqual(script.calls[0]?.method, "POST");
			assert.strictEqual(script.calls[0]?.path, "/repos/acme/widget/actions/workflows/release.yml/dispatches");
			assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), {
				ref: "main",
				inputs: { dryRun: "false" },
			});
			assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], "2026-03-10");
		}),
	);

	it.effect("a client pinned before 2026-03-10 sends return_run_details", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: DETAILS }],
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.dispatchWithRun("release.yml", "main"),
				{ apiVersion: "2022-11-28" },
			);
			assert.isTrue(Option.isSome(value));
			assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), { ref: "main", return_run_details: true });
			assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], "2022-11-28");

			// The boundary itself: the removing version does not send it.
			const { requested } = yield* viaFixtures(
				{ request: { [ROUTE]: DETAILS }, apiVersion: "2026-03-10" },
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.dispatchWithRun("release.yml", "main"),
			);
			assert.notProperty(requested[0]?.params ?? {}, "return_run_details");
			const older = yield* viaFixtures(
				{ request: { [ROUTE]: DETAILS }, apiVersion: "2026-03-09" },
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.dispatchWithRun("release.yml", "main"),
			);
			assert.strictEqual(older.requested[0]?.params.return_run_details, true);
		}),
	);

	it.effect("a 204 with no body is None, not a failure", () =>
		Effect.gen(function* () {
			// What an older api-version answers: driven
			// through the real client so octokit's own 204 handling is what is read.
			const { value, script } = yield* drive(
				[{ status: 204 }],
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.dispatchWithRun("release.yml", "main"),
			);
			assert.isTrue(Option.isNone(value));
			assert.strictEqual(script.count(), 1);
		}),
	);

	it.effect("a fixture stubbed with null, the no-body convention, is None too", () =>
		Effect.gen(function* () {
			const { value } = yield* viaFixtures(
				{ request: { "POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches": null } },
				WorkflowDispatch,
				WorkflowDispatch.WorkflowDispatch,
				(w) => w.dispatchWithRun("release.yml", "main"),
			);
			assert.isTrue(Option.isNone(value));
		}),
	);

	it.effect("a 200 whose body is not run details fails decode", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				drive(
					[{ status: 200, body: { workflow_run_id: "nine", run_url: DETAILS.run_url } }],
					WorkflowDispatch,
					WorkflowDispatch.WorkflowDispatch,
					(w) => w.dispatchWithRun("release.yml", "main"),
				),
			);
			assert.strictEqual(error._tag, "GitHubError");
			assert.strictEqual(error.kind, "decode");
			assert.strictEqual(error.operation, "WorkflowDispatch.dispatchWithRun");
		}),
	);

	it.effect("a 404 or 422 passes through as the client classified it", () =>
		Effect.gen(function* () {
			for (const [status, kind] of [
				[404, "notFound"],
				[422, "rejected"],
			] as const) {
				const error = yield* Effect.flip(
					viaFixtures(
						{ request: { [ROUTE]: GitHubFixtures.makeRawFailure({ status, body: { message: "nope" } }) } },
						WorkflowDispatch,
						WorkflowDispatch.WorkflowDispatch,
						(w) => w.dispatchWithRun("release.yml", "main"),
					),
				);
				if (error._tag !== "GitHubError") return assert.fail(`expected a GitHubError, got ${error._tag}`);
				assert.strictEqual(error.kind, kind, String(status));
				assert.strictEqual(error.status, status);
			}
		}),
	);

	it.effect("plain dispatch does not send return_run_details", () =>
		Effect.gen(function* () {
			const { script } = yield* drive([{ status: 204 }], WorkflowDispatch, WorkflowDispatch.WorkflowDispatch, (w) =>
				w.dispatch("release.yml", "main", { dryRun: "false" }),
			);
			assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), {
				ref: "main",
				inputs: { dryRun: "false" },
			});
		}),
	);

	it.effect("makeTest names dispatchWithRun when it is unstubbed", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				Effect.provide(WorkflowDispatch.makeTest().dispatchWithRun("a.yml", "main"), Repo.layer(REPO)),
			);
			assert.match(defectMessage(exit) ?? "", /dispatchWithRun\(\) was called but not stubbed/);
		}),
	);
});

describe("WorkflowDispatch.dispatchAndWait run identity", () => {
	const runById = (status: string, conclusion?: string) => ({
		status: 200,
		body: {
			id: 9001,
			status,
			html_url: "https://github.com/acme/widget/actions/runs/9001",
			...(conclusion !== undefined ? { conclusion } : {}),
		},
	});

	it.effect("polls exactly the run GitHub reported, never the run list", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{
					status: 200,
					body: {
						workflow_run_id: 9001,
						run_url: "https://api.github.com/repos/acme/widget/actions/runs/9001",
						html_url: "https://github.com/acme/widget/actions/runs/9001",
					},
				},
				runById("queued"),
				runById("in_progress"),
				runById("completed", "success"),
			]);
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (workflows) =>
						workflows.dispatchAndWait("ci.yml", "main", {
							poll: { interval: Duration.seconds(1), timeout: Duration.seconds(30) },
						}),
					),
					WorkflowDispatch.layer.pipe(Layer.provideMerge(base)),
				),
			);
			// Past the whole poll window, so a regression that polls the wrong route
			// fails on the assertions below instead of hanging.
			yield* TestClock.adjust(Duration.seconds(60));
			const status = yield* Fiber.join(fiber);
			assert.strictEqual(status.id, 9001);
			assert.strictEqual(status.conclusion, "success");
			const polls = script.calls.slice(1);
			assert.lengthOf(polls, 3);
			for (const call of polls) {
				assert.strictEqual(call.method, "GET");
				assert.strictEqual(call.path, "/repos/acme/widget/actions/runs/9001");
			}
		}),
	);

	it.effect("falls back to the run list when the dispatch answers 204", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 204 },
				{
					status: 200,
					body: {
						total_count: 1,
						workflow_runs: [
							{
								id: 5,
								status: "completed",
								conclusion: "success",
								html_url: "https://x/5",
								path: ".github/workflows/ci.yml",
							},
						],
					},
				},
			]);
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.flatMap(WorkflowDispatch.WorkflowDispatch, (workflows) =>
						workflows.dispatchAndWait("ci.yml", "main", {
							poll: { interval: Duration.seconds(1), timeout: Duration.seconds(30) },
						}),
					),
					WorkflowDispatch.layer.pipe(Layer.provideMerge(base)),
				),
			);
			yield* TestClock.adjust(Duration.seconds(10));
			const status = yield* Fiber.join(fiber);
			assert.strictEqual(status.id, 5);
			assert.strictEqual(script.calls[1]?.path, "/repos/acme/widget/actions/workflows/ci.yml/runs");
			assert.strictEqual(script.queryOf(1).get("branch"), "main");
			assert.isTrue(script.queryOf(1).get("created")?.startsWith(">=") ?? false);
		}),
	);
});
