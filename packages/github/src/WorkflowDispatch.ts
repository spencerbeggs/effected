import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { GitHubClient } from "./GitHubClient.js";
import * as GitHubError from "./GitHubError.js";
import { numericId } from "./internal/ids.js";
import { SingleAttempt } from "./internal/singleAttempt.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed, unstubbedRead } from "./internal/unstubbed.js";
import { PageOptions } from "./PageOptions.js";
import { Repo } from "./Repo.js";

/**
 * The wait for a dispatched run ran out before the run was seen to finish.
 *
 * @remarks
 * The workflow was dispatched. Its run may still be going, and nothing cancels
 * it, or it may have finished: the last check can go unanswered, or fail in a
 * way a retry might have cured. Dispatching again starts a second run.
 *
 * @public
 */
export class RunTimeoutError extends Schema.TaggedError<RunTimeoutError>()("RunTimeoutError", {
	/** The workflow that was dispatched, as the caller named it. */
	workflow: Schema.String,
	/** The ref it was dispatched on. */
	ref: Schema.String,
	/** The `timeout` of {@link PollOptions}, or its default. */
	timeout: Schema.DurationFromMillis,
}) {
	override get message(): string {
		return `workflow ${this.workflow} was not seen to finish within ${Duration.format(this.timeout)}`;
	}
}

/**
 * Where a workflow run has got to.
 *
 * @public
 */
export class WorkflowRunStatus extends Schema.Class<WorkflowRunStatus>("WorkflowRunStatus")({
	/** The run's numeric id. */
	id: Schema.Int,
	/** `queued`, `in_progress`, `completed`, … */
	status: Schema.String,
	/** Set once `status` is `completed`. */
	conclusion: Schema.optionalKey(Schema.String),
	/** The run's web URL. */
	url: Schema.String,
	/**
	 * Which attempt of the run this is: 1 for the first, one more for each
	 * re-run. Absent when the server does not report it.
	 */
	runAttempt: Schema.optionalKey(Schema.Int),
	/**
	 * The login of the user who started this attempt (GitHub's
	 * `triggering_actor`), which is the user who re-ran the run when the attempt
	 * is a re-run. Absent when the server does not report it.
	 */
	triggeringActor: Schema.optionalKey(Schema.String),
}) {
	/** Has the run finished, whatever the outcome? */
	get isDone(): boolean {
		return this.status === "completed";
	}
}

/**
 * The run a `workflow_dispatch` created, as GitHub reports it when asked.
 *
 * @remarks
 * Returned by {@link WorkflowDispatchShape.dispatchWithRun}. `runId` is usable
 * directly with {@link WorkflowDispatchShape.runStatus},
 * {@link WorkflowDispatchShape.cancelRun} and
 * {@link WorkflowDispatchShape.rerun}.
 *
 * @public
 */
export class DispatchedRun extends Schema.Class<DispatchedRun>("DispatchedRun")({
	/** The created run's numeric id. */
	runId: Schema.Int,
	/** The run's API URL. */
	runUrl: Schema.String,
	/** The run's web URL. */
	htmlUrl: Schema.String,
}) {}

/**
 * One workflow defined in the repository.
 *
 * @remarks
 * `state` is GitHub's own value — `active`, `disabled_manually`,
 * `disabled_inactivity`, and so on. It is reported rather than interpreted:
 * whether a *disabled* workflow counts for a given GitHub feature is that
 * feature's rule, not this package's. Callers that care filter on it
 * themselves.
 *
 * @public
 */
export interface WorkflowInfo {
	/** The workflow's numeric id, usable as `workflow_id` on other routes. */
	readonly id: number;
	/** The workflow's display name. */
	readonly name: string;
	/** Repository-relative path, e.g. `.github/workflows/ci.yml`. */
	readonly path: string;
	/** GitHub's state string; see the remarks above before branching on it. */
	readonly state: string;
}

/**
 * How often to poll for a dispatched run, and how long to keep polling.
 *
 * @public
 */
export interface PollOptions {
	/** How long to pause between checks. Defaults to ten seconds. Must be longer than zero. */
	readonly interval?: Duration.Duration | undefined;
	/**
	 * How long to wait, from the dispatch's answer on, requests and their
	 * retries included. Defaults to five minutes. Must be longer than zero.
	 *
	 * @remarks
	 * A last check is made when it runs out, so a run that finished in time is
	 * found whatever the `interval`. That check is one request, not retried and
	 * given ten seconds at most, and the wait can end that much later. A token
	 * renewal the check needs is retried inside the same ten seconds.
	 */
	readonly timeout?: Duration.Duration | undefined;
}

const DEFAULT_INTERVAL = Duration.seconds(10);
const DEFAULT_TIMEOUT = Duration.minutes(5);
/** How long the check made at the timeout may take. */
const LAST_CHECK_LIMIT = Duration.seconds(10);

/**
 * What {@link WorkflowDispatchShape.rerun} may be told about the run.
 *
 * @public
 */
export interface RerunOptions {
	/**
	 * The attempt the caller last saw the run on (`WorkflowRunStatus.runAttempt`).
	 *
	 * @remarks
	 * Read only when GitHub refuses the re-run. Given, the refusal counts as a
	 * re-run exactly when the run is then on a later attempt. Omitted, the
	 * looser rule in {@link WorkflowDispatchShape.rerun}'s remarks applies.
	 */
	readonly fromAttempt?: number | undefined;
}

/**
 * Options for {@link WorkflowDispatchShape.dispatchAndWait}.
 *
 * @public
 */
export interface DispatchAndWaitOptions {
	/** The workflow's inputs, by name. */
	readonly inputs?: Record<string, string> | undefined;
	/** How often to check the run, and for how long. */
	readonly poll?: PollOptions | undefined;
}

/**
 * Dispatch workflows, wait for the run they start, re-run or cancel a run, and
 * list the repository's workflows.
 *
 * @public
 */
export interface WorkflowDispatchShape {
	/**
	 * Fire a `workflow_dispatch` event and discard GitHub's answer; use
	 * {@link WorkflowDispatchShape.dispatchWithRun} when the run id is needed.
	 */
	readonly dispatch: (
		workflow: string,
		ref: string,
		inputs?: Record<string, string>,
	) => Effect.Effect<void, GitHubError.GitHubError, Repo>;
	/**
	 * Fire a `workflow_dispatch` event and report the run it created.
	 *
	 * @remarks
	 * Sends the same request as {@link WorkflowDispatchShape.dispatch}. Under
	 * the api-version the client pins by default, GitHub answers every dispatch
	 * with 200 and the run's id and URLs, which arrive as `Option.some` of a
	 * {@link DispatchedRun}; a 200 body that does not have that shape fails with
	 * a `decode` `GitHubError`.
	 *
	 * A 204 with no body is `Option.none()`. That is what an older api-version
	 * answers when it does not report the run — a GitHub Enterprise Server that
	 * predates the field, say — and it is **not a failure**: the workflow was
	 * dispatched, the server just did not say which run it created.
	 *
	 * Older api-versions report the run only when asked, so a client pinned
	 * before `2026-03-10` (`GitHubClientShape.apiVersion`) sends
	 * `return_run_details: true`; from `2026-03-10` on the flag is removed from
	 * the request and is not sent.
	 *
	 * Under `GitHubClient.layerFixture`, stub the 204 the way every other
	 * no-body route is stubbed: answer the dispatch route with `null`. `""`
	 * (what octokit itself hands back for an empty body) works too.
	 *
	 * Every failure of the request itself (a 404 for an unknown workflow, a 422
	 * for a workflow without a `workflow_dispatch` trigger, …) is the
	 * `GitHubError` the client classified, passed through unchanged.
	 */
	readonly dispatchWithRun: (
		workflow: string,
		ref: string,
		inputs?: Record<string, string>,
	) => Effect.Effect<Option.Option<DispatchedRun>, GitHubError.GitHubError, Repo>;
	/** Read one workflow run's status. */
	readonly runStatus: (runId: number) => Effect.Effect<WorkflowRunStatus, GitHubError.GitHubError, Repo>;
	/**
	 * Cancel a workflow run.
	 *
	 * @remarks
	 * `"cancelled"` when GitHub accepted the cancellation (202; the run stops
	 * shortly after, not necessarily before this returns). GitHub answers 409
	 * when the run has already finished, which is `"alreadyCompleted"` rather
	 * than a failure: the run is not running either way. Any other failure,
	 * such as a 404 for an unknown run, is a `GitHubError`.
	 */
	readonly cancelRun: (runId: number) => Effect.Effect<"cancelled" | "alreadyCompleted", GitHubError.GitHubError, Repo>;
	/**
	 * Re-run a workflow run: every job of it, as a new attempt under the same
	 * run id.
	 *
	 * @remarks
	 * `"rerun"` when GitHub accepted the request (201). `"refused"` when GitHub
	 * will not re-run this run: a 409, a 422, or a 403 that is not a rate limit,
	 * which is also what a token without permission to re-run gets.
	 *
	 * A rate limit (a 429, or a 403 carrying `retry-after` or an exhausted
	 * rate-limit budget), a 5xx and a network failure are never `"refused"`.
	 * Each fails with the retryable `GitHubError` the client classified, as does
	 * every other failure, such as a 404 for an unknown run.
	 *
	 * **A refusal is checked against the run before it is reported.** A re-run
	 * can land while its reply is lost, and the request that follows, whether
	 * the client's own retry or the caller's, is then refused because the run
	 * is already running again. So on a refusal this reads the run once
	 * ({@link WorkflowDispatchShape.runStatus}) and answers by what it finds:
	 *
	 * - With `options.fromAttempt`: `"rerun"` when the run's `runAttempt` is
	 *   greater than `fromAttempt`, otherwise `"refused"`. The run's status is
	 *   not consulted. This is the exact form; pass the `runAttempt` of the
	 *   status that made you decide to re-run.
	 * - Without it: `"rerun"` when the run's `runAttempt` is greater than 1 or
	 *   its status is not `completed`, otherwise `"refused"`. This form cannot
	 *   tell a re-run made earlier from one made by this call, so a run that
	 *   was already re-run once and is refused now answers `"rerun"`, and so
	 *   does a run still on its first attempt that has not finished.
	 *
	 * Either way `"rerun"` after a refusal means "the run is on a later
	 * attempt", not "this call started it": a re-run somebody else made in the
	 * meantime answers the same. A server that reports no `run_attempt` never
	 * counts as being on a later attempt.
	 *
	 * When that read itself fails, its `GitHubError` is the failure: the
	 * refusal is not reported as `"refused"` on evidence that was never read.
	 */
	readonly rerun: (
		runId: number,
		options?: RerunOptions,
	) => Effect.Effect<"rerun" | "refused", GitHubError.GitHubError, Repo>;
	/**
	 * Every workflow defined in the repository.
	 *
	 * @remarks
	 * The question this answers is "does this repository have workflows at all",
	 * which nothing else in the package could ask: repository *languages* come
	 * from linguist and can never report `actions`, while GitHub validates that
	 * language against workflow **files**. A consumer offering CodeQL setup
	 * otherwise has to either request `actions` blindly and absorb a 422, or
	 * drop it for every repository including the ones where it is valid.
	 *
	 * An empty array is the honest answer for a repository with no workflows,
	 * not an error.
	 */
	readonly list: Effect.Effect<ReadonlyArray<WorkflowInfo>, GitHubError.GitHubError, Repo>;
	/**
	 * Dispatch, find the run it created, and wait for it to finish.
	 *
	 * @remarks
	 * "Not finished yet" is never an error. The run is checked at once, after
	 * each `poll.interval`, and a last time when `poll.timeout` runs out. If that
	 * last check does not find it finished, gets no answer within ten seconds, or
	 * fails in a way a retry might have cured, the wait fails with
	 * {@link RunTimeoutError}. The timeout counts the time requests and their
	 * retries take, and a request still in progress when it runs out is aborted
	 * for the last check. The run itself is not cancelled.
	 *
	 * A `poll.interval` or `poll.timeout` that is not longer than zero fails with
	 * a `refused` `GitHubError`, and nothing is dispatched.
	 *
	 * The run is identified by {@link WorkflowDispatchShape.dispatchWithRun}:
	 * when GitHub reports the run it created, exactly that run is polled, so
	 * concurrent dispatches cannot be confused. When it does not (a 204 from an
	 * older api-version), the run is found
	 * instead among the workflow's own `workflow_dispatch` runs, by branch and
	 * creation time. `workflow` is then a numeric id, a whole file name, or a
	 * path whose last segment is the file name. On that fallback alone, concurrent dispatches of the same workflow
	 * on the same ref can be confused.
	 */
	readonly dispatchAndWait: (
		workflow: string,
		ref: string,
		options?: DispatchAndWaitOptions,
	) => Effect.Effect<WorkflowRunStatus, GitHubError.GitHubError | RunTimeoutError, Repo>;
}

/**
 * Dispatch workflows, wait for the run they start, re-run or cancel a run, and
 * list the repository's workflows.
 *
 * @remarks
 * Provide it with {@link WorkflowDispatch.layer}, which needs a `GitHubClient`;
 * each method also needs a `Repo` in `R`. `list` is an `Effect` value, not a
 * function.
 *
 * @example
 * ```ts
 * import { WorkflowDispatch } from "@effected/github";
 * import { Duration, Effect } from "effect";
 *
 * const release = Effect.gen(function* () {
 *   const workflows = yield* WorkflowDispatch;
 *   const run = yield* workflows.dispatchAndWait("release.yml", "main", {
 *     inputs: { dryRun: "false" },
 *     poll: { interval: Duration.seconds(15), timeout: Duration.minutes(20) },
 *   });
 *   return run.conclusion;
 * });
 * ```
 *
 * @public
 */
export class WorkflowDispatch extends Context.Service<WorkflowDispatch, WorkflowDispatchShape>()(
	"@effected/github/WorkflowDispatch",
) {
	/** The live service, built over a `GitHubClient`. */
	static readonly layer: Layer.Layer<WorkflowDispatch, never, GitHubClient> = Layer.effect(
		this,
		Effect.map(GitHubClient, (client) => make(client)),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<WorkflowDispatchShape> = {}): WorkflowDispatchShape => ({
		dispatch: overrides.dispatch ?? (() => dies("dispatch")),
		dispatchWithRun: overrides.dispatchWithRun ?? (() => dies("dispatchWithRun")),
		runStatus: overrides.runStatus ?? (() => dies("runStatus")),
		cancelRun: overrides.cancelRun ?? (() => dies("cancelRun")),
		rerun: overrides.rerun ?? (() => dies("rerun")),
		// A value member: the double holds the dying effect itself, which fails
		// only the tests that run `list`, not every test that provides the double.
		list: overrides.list ?? unread("list"),
		dispatchAndWait: overrides.dispatchAndWait ?? (() => dies("dispatchAndWait")),
	});

	/** {@link WorkflowDispatch.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<WorkflowDispatchShape> = {}): Layer.Layer<WorkflowDispatch> =>
		Layer.succeed(WorkflowDispatch, WorkflowDispatch.makeTest(overrides));
}

const dies = unstubbed("WorkflowDispatch.makeTest");
const unread = unstubbedRead("WorkflowDispatch.makeTest");

const statusOf = (raw: {
	id: number | bigint;
	status?: string | null;
	conclusion?: string | null;
	html_url: string;
	run_attempt?: number | undefined;
	triggering_actor?: { login: string } | null | undefined;
}): WorkflowRunStatus =>
	WorkflowRunStatus.make({
		id: numericId(raw.id),
		status: raw.status ?? "unknown",
		...(raw.conclusion != null ? { conclusion: raw.conclusion } : {}),
		url: raw.html_url,
		...(raw.run_attempt != null ? { runAttempt: raw.run_attempt } : {}),
		...(raw.triggering_actor != null ? { triggeringActor: raw.triggering_actor.login } : {}),
	});

/** A run's `path` can name its ref after the file, as `.github/workflows/ci.yml@main`. */
const PATH_REF = /(\.ya?ml)@.*$/;

/**
 * Is this a run of `workflow`, which GitHub takes as an id or a file name? A
 * name matches whole path segments, so `ci.yml` is not `other-ci.yml`, and a
 * run that reports no path is no workflow's.
 */
const isRunOf = (
	workflow: string,
	run: { readonly path?: string | null | undefined; readonly workflow_id?: number | bigint | undefined },
): boolean => {
	if (/^\d+$/.test(workflow)) return String(run.workflow_id) === workflow;
	const path = run.path?.replace(PATH_REF, "$1");
	return path === workflow || (path?.endsWith(`/${workflow}`) ?? false);
};

/** Has the run been found, and has it finished? */
const isFinished = (found: Option.Option<WorkflowRunStatus>): found is Option.Some<WorkflowRunStatus> =>
	Option.isSome(found) && found.value.isDone;

/** The statuses GitHub refuses a re-run with; a 403 among them only when it is not a rate limit. */
const isRerunRefusal = (error: GitHubError.GitHubError): boolean =>
	!error.retryable && (error.status === 403 || error.status === 409 || error.status === 422);

/** GitHub's `workflow-dispatch-response`; the id is `number | bigint` in the generated types. */
const DispatchResponse = Schema.Struct({
	workflow_run_id: Schema.Union([Schema.Number, Schema.BigInt]),
	run_url: Schema.String,
	html_url: Schema.String,
});

const decodeDispatchResponse = Schema.decodeUnknownEffect(DispatchResponse);
const decodeDispatchedRun = Schema.decodeUnknownEffect(DispatchedRun);

/** The api-version that reports the run unasked and removed `return_run_details`. */
const RUN_DETAILS_BY_DEFAULT = "2026-03-10";

const make = (client: GitHubClient["Service"]): WorkflowDispatchShape => {
	const dispatch = Effect.fn("effected.github.WorkflowDispatch.dispatch")(function* (
		workflow: string,
		ref: string,
		inputs?: Record<string, string>,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.workflow]: workflow,
			[Attr.ref]: ref,
		});
		yield* client.request("POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches", {
			owner,
			repo,
			workflow_id: workflow,
			ref,
			...(inputs !== undefined ? { inputs } : {}),
		});
	}, SpanSeal.seal);

	const dispatchWithRun = Effect.fn("effected.github.WorkflowDispatch.dispatchWithRun")(function* (
		workflow: string,
		ref: string,
		inputs?: Record<string, string>,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.workflow]: workflow,
			[Attr.ref]: ref,
		});
		const data: unknown = yield* client.request(
			"POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches",
			{
				owner,
				repo,
				workflow_id: workflow,
				ref,
				...(inputs !== undefined ? { inputs } : {}),
				// Calendar versions compare correctly as strings.
				...(client.apiVersion < RUN_DETAILS_BY_DEFAULT ? { return_run_details: true } : {}),
			},
		);
		// The client hands back only `data`. The transport answers a 204 (or 205)
		// without reading the body, leaving `data` at its initial `""`;
		// any 2xx with a body is parsed. So `""` is exactly "no run details".
		// `null` is the fixture convention for a no-body route; a real 200 body
		// never parses to a bare `null`, so accepting it costs nothing.
		if (data === "" || data === null) return Option.none<DispatchedRun>();
		const run = yield* decodeDispatchResponse(data).pipe(
			Effect.flatMap((raw) =>
				decodeDispatchedRun({
					runId: numericId(raw.workflow_run_id),
					runUrl: raw.run_url,
					htmlUrl: raw.html_url,
				}),
			),
			Effect.catchTag("SchemaError", (error) =>
				Effect.fail(
					GitHubError.decodeFailed("WorkflowDispatch.dispatchWithRun", "GitHub returned unexpected run details", error),
				),
			),
		);
		return Option.some(run);
	}, SpanSeal.seal);

	const runStatus = Effect.fn("effected.github.WorkflowDispatch.runStatus")(function* (runId: number) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.runId]: runId });
		const raw = yield* client.request("GET /repos/{owner}/{repo}/actions/runs/{run_id}", {
			owner,
			repo,
			run_id: runId,
		});
		return statusOf(raw);
	}, SpanSeal.seal);

	const list = Effect.fn("effected.github.WorkflowDispatch.list")(function* () {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo });
		// Paginated. A single `request` returns one page, so a repository with more
		// workflows than a page holds would silently report a subset — and the
		// symptom is a length that disagrees with GitHub's own total_count.
		const workflows = yield* client.paginate("GET /repos/{owner}/{repo}/actions/workflows", { owner, repo });
		return workflows.map(
			(workflow): WorkflowInfo => ({
				id: workflow.id,
				name: workflow.name,
				path: workflow.path,
				state: workflow.state,
			}),
		);
	}, SpanSeal.seal);

	const cancelRun = Effect.fn("effected.github.WorkflowDispatch.cancelRun")(function* (runId: number) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.runId]: runId });
		return yield* client
			.request("POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel", { owner, repo, run_id: runId })
			.pipe(
				Effect.as("cancelled" as const),
				// 409 is GitHub's answer for a run that already finished.
				Effect.catchIf(
					(error) => error.status === 409,
					() => Effect.succeed("alreadyCompleted" as const),
				),
			);
	}, SpanSeal.seal);

	const rerun = Effect.fn("effected.github.WorkflowDispatch.rerun")(function* (runId: number, options?: RerunOptions) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.runId]: runId });
		return yield* client
			.request("POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun", { owner, repo, run_id: runId })
			.pipe(
				Effect.as("rerun" as const),
				// A refusal may be the echo of a re-run that landed and whose reply
				// was lost, so the run decides, not the status code.
				Effect.catchIf(isRerunRefusal, () =>
					Effect.map(runStatus(runId), (run) => {
						const attempt = run.runAttempt ?? 0;
						const landed =
							options?.fromAttempt !== undefined ? attempt > options.fromAttempt : attempt > 1 || !run.isDone;
						return landed ? ("rerun" as const) : ("refused" as const);
					}),
				),
			);
	}, SpanSeal.seal);

	return {
		dispatch,
		dispatchWithRun,
		runStatus,
		cancelRun,
		rerun,
		list: list(),

		dispatchAndWait: Effect.fn("effected.github.WorkflowDispatch.dispatchAndWait")(function* (
			workflow: string,
			ref: string,
			options?: DispatchAndWaitOptions,
		) {
			const { owner, repo } = yield* Repo;
			const interval = options?.poll?.interval ?? DEFAULT_INTERVAL;
			const timeout = options?.poll?.timeout ?? DEFAULT_TIMEOUT;
			yield* Effect.annotateCurrentSpan({
				[Attr.owner]: owner,
				[Attr.repo]: repo,
				[Attr.workflow]: workflow,
				[Attr.ref]: ref,
			});
			for (const [option, length] of Object.entries({ interval, timeout })) {
				if (Duration.isPositive(length)) continue;
				return yield* GitHubError.refused(
					"WorkflowDispatch.dispatchAndWait",
					`poll.${option} must be longer than zero, got ${Duration.format(length)}`,
				);
			}

			// `dispatchedAt` is read before the dispatch so that, on the 204 fallback
			// where the run has to be found by when it was created, a run created in
			// the same second is not missed.
			const dispatchedAt = yield* Effect.map(DateTime.now, DateTime.formatIso);
			const dispatched = yield* dispatchWithRun(workflow, ref, options?.inputs);

			const findRun: Effect.Effect<Option.Option<WorkflowRunStatus>, GitHubError.GitHubError, Repo> = Option.isSome(
				dispatched,
			)
				? // GitHub named the run: poll exactly it, so a concurrent dispatch of the
					// same workflow on the same ref cannot be mistaken for it.
					Effect.map(runStatus(dispatched.value.runId), Option.some)
				: // No run details (an older GitHub Enterprise Server): find the run by
					// creation time and branch among the workflow's own dispatched runs,
					// so the repository's other runs cannot push it off the page.
					Effect.gen(function* () {
						const runs = yield* client.paginate(
							"GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs",
							{
								owner,
								repo,
								// GitHub documents an id or a file name here.
								workflow_id: workflow.slice(workflow.lastIndexOf("/") + 1),
								event: "workflow_dispatch",
								created: `>=${dispatchedAt}`,
								branch: ref,
							},
							PageOptions.make({ perPage: 10, maxPages: 1 }),
						);
						const match = runs.find((run) => isRunOf(workflow, run));
						return match === undefined ? Option.none<WorkflowRunStatus>() : Option.some(statusOf(match));
					});

			let attempts = 0;
			const check = Effect.suspend(() => {
				attempts += 1;
				return Effect.andThen(Effect.annotateCurrentSpan({ [Attr.attempts]: attempts }), findRun);
			});
			// A clock that is only ever moved forward, so a corrected system time does not change how long this waits.
			const nowMillis = Effect.map(Clock.monotonicTimeNanos, (nanos) => Number(nanos) / 1_000_000);
			const deadline = (yield* nowMillis) + Duration.toMillis(timeout);
			const pause = Duration.toMillis(interval);

			while (true) {
				// A check still waiting at the deadline is given up for the last one, whose answer is newer.
				const checked = yield* Effect.timeoutOption(check, Duration.millis(deadline - (yield* nowMillis)));
				if (Option.isSome(checked) && isFinished(checked.value)) return checked.value.value;
				const left = Math.max(0, deadline - (yield* nowMillis));
				yield* Effect.sleep(Duration.millis(Math.min(pause, left)));
				if (left <= pause) break;
			}

			const last = yield* check.pipe(
				Effect.provideService(SingleAttempt, true),
				Effect.timeoutOption(LAST_CHECK_LIMIT),
				// What another attempt might have answered is not known, which is what running out means.
				Effect.catchIf(
					(error) => error.retryable,
					() => Effect.succeedNone,
				),
			);
			if (Option.isSome(last) && isFinished(last.value)) return last.value.value;
			return yield* new RunTimeoutError({ workflow, ref, timeout });
		}, SpanSeal.seal),
	};
};
