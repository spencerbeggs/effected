import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { GitHubClient } from "./GitHubClient.js";
import * as GitHubError from "./GitHubError.js";
import { numericId } from "./internal/ids.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import type { PageOptions } from "./PageOptions.js";
import { Repo } from "./Repo.js";

/** How a check run finished. @public */
export const CheckConclusion = Schema.Literals([
	"success",
	"failure",
	"neutral",
	"cancelled",
	"timed_out",
	"action_required",
	"skipped",
]);

/**
 * The phase of its lifecycle a check run is in, as GitHub reports it.
 *
 * @remarks
 * `"waiting"`, `"requested"` and `"pending"` are reserved for GitHub Actions
 * runs; an integrator can only write `"queued"`, `"in_progress"` and, through
 * {@link CheckRunShape.complete}, `"completed"`.
 *
 * @public
 */
export const CheckRunStatus = Schema.Literals([
	"queued",
	"in_progress",
	"completed",
	"waiting",
	"requested",
	"pending",
]);

/**
 * How a check run finished, as GitHub reports it: every
 * {@link CheckConclusion} plus `"stale"`.
 *
 * @remarks
 * GitHub's check-run response schema omits `"stale"`, but its update
 * endpoint documents it: *"You cannot change a check run conclusion to
 * `stale`, only GitHub can set this."* GitHub sets it on a run left
 * incomplete too long, so a read that refused it would fail on any commit
 * carrying one. It is read-only, which is why {@link CheckConclusion}, the
 * write set, does not include it.
 *
 * @public
 */
export const ReportedCheckConclusion = Schema.Literals([
	"success",
	"failure",
	"neutral",
	"cancelled",
	"timed_out",
	"action_required",
	"skipped",
	"stale",
]);

/** How serious an annotation is. @public */
export const AnnotationLevel = Schema.Literals(["notice", "warning", "failure"]);

/**
 * One annotation on a check run.
 *
 * @public
 */
export class Annotation extends Schema.Class<Annotation>("Annotation")({
	/** Repository-relative path. */
	path: Schema.String,
	/** First line of the range, 1-based. */
	startLine: Schema.Int,
	/** Last line of the range, 1-based. */
	endLine: Schema.Int,
	level: AnnotationLevel,
	message: Schema.String,
	title: Schema.optionalKey(Schema.String),
}) {}

/**
 * A check run's rendered output.
 *
 * @remarks
 * GitHub's limits are **byte** limits, and that distinction is the whole reason
 * this class exists rather than a struct: `✅`, `❌`, `🦋` and `│` cost several
 * bytes each, so a character-count check passes while the request comes back
 * 422 saying *"summary exceeds a maximum bytesize of 65535"*. Use
 * {@link CheckRunOutput.truncated} to cut an output to fit.
 *
 * @public
 */
export class CheckRunOutput extends Schema.Class<CheckRunOutput>("CheckRunOutput")({
	title: Schema.String,
	/** Markdown shown under the title. Capped at 65535 **bytes**. */
	summary: Schema.String,
	/** Longer markdown. Capped at 65535 **bytes**. */
	text: Schema.optionalKey(Schema.String),
	/** At most 50 per request; the rest are dropped by {@link CheckRunOutput.truncated}. */
	annotations: Schema.optionalKey(Schema.Array(Annotation)),
}) {
	/** GitHub's cap on `summary` and `text`, in UTF-8 bytes. */
	static readonly LIMIT_BYTES = 65_535;
	/** GitHub's cap on annotations per request. */
	static readonly MAX_ANNOTATIONS = 50;
	/** Appended when a field had to be cut. */
	static readonly NOTICE = "\n\n_…truncated (exceeded GitHub's 65535-byte check limit)._";

	/**
	 * This output, cut to fit GitHub's limits.
	 *
	 * @remarks
	 * Pure, so the byte arithmetic is testable with no client, no layer and no
	 * network — which is what lets a property test hammer it with arbitrary
	 * multi-byte input.
	 */
	truncated(): CheckRunOutput {
		const annotations = this.annotations;
		return CheckRunOutput.make({
			title: this.title,
			summary: capBytes(this.summary),
			...(this.text !== undefined ? { text: capBytes(this.text) } : {}),
			...(annotations !== undefined ? { annotations: annotations.slice(0, CheckRunOutput.MAX_ANNOTATIONS) } : {}),
		});
	}
}

/**
 * A button on a check run, shown in GitHub's UI once the run has completed.
 *
 * @remarks
 * A click sends the App that owns the run a `check_run` webhook whose `action`
 * is `"requested_action"`, with this `identifier` as
 * `requested_action.identifier`. This package sends the button; receiving the
 * webhook is the App's own work.
 *
 * GitHub limits each field's length, and `make` throws on a longer one. Length
 * is counted in UTF-16 code units, as `string.length` does, so an emoji counts
 * as two or more. The type is structural: a plain object of the same
 * shape type-checks unmeasured, and GitHub refuses a long field in it with a
 * 422. Build actions with `make`, or decode them.
 *
 * @public
 */
export class CheckRunAction extends Schema.Class<CheckRunAction>("CheckRunAction")({
	/** The button's text, at most 20 characters. */
	label: Schema.String.check(Schema.isMaxLength(20)),
	/** What the button does, at most 40 characters. */
	description: Schema.String.check(Schema.isMaxLength(40)),
	/** Your own id for the button, sent back in the webhook; at most 20 characters. */
	identifier: Schema.String.check(Schema.isMaxLength(20)),
}) {}

/**
 * The buttons of one check run: at most three, which is GitHub's limit.
 *
 * @remarks
 * A fourth element is a compile error, and so is an array whose length the
 * compiler does not know. Decode such an array with this schema, which fails
 * typed on more than three rather than dropping any.
 *
 * @public
 */
export const CheckRunActions = Schema.Union([
	Schema.Tuple([]),
	Schema.Tuple([CheckRunAction]),
	Schema.Tuple([CheckRunAction, CheckRunAction]),
	Schema.Tuple([CheckRunAction, CheckRunAction, CheckRunAction]),
]);

/** The buttons of one check run, at most three. @public */
export type CheckRunActions = typeof CheckRunActions.Type;

/** UTF-8 encoder for the byte arithmetic; portable, unlike Node's `Buffer`. */
const utf8 = new TextEncoder();

/**
 * UTF-8 decoder for the cut. Non-fatal, so a code point split by the cut decodes
 * to U+FFFD for the trim loop to drop rather than throwing; `ignoreBOM` keeps a
 * leading BOM as content, as `Buffer` did.
 */
const utf8Lenient = new TextDecoder("utf-8", { fatal: false, ignoreBOM: true });

/**
 * Cut `value` to GitHub's byte budget without leaving a broken code point.
 *
 * @remarks
 * Slicing a UTF-8 buffer mid-character decodes to U+FFFD. Splitting a four-byte
 * code point can produce **more than one** replacement character, so the trim
 * loops rather than dropping a single one.
 *
 * `TextEncoder`/`TextDecoder` rather than `Buffer`, which is a Node global: a
 * Worker without `nodejs_compat` would throw a `ReferenceError` here.
 */
const capBytes = (value: string): string => {
	const bytes = utf8.encode(value);
	if (bytes.length <= CheckRunOutput.LIMIT_BYTES) return value;
	const budget = CheckRunOutput.LIMIT_BYTES - utf8.encode(CheckRunOutput.NOTICE).length;
	let cut = utf8Lenient.decode(bytes.subarray(0, budget));
	while (cut.endsWith("\uFFFD")) cut = cut.slice(0, -1);
	return `${cut}${CheckRunOutput.NOTICE}`;
};

/**
 * The rendered output a check run reports: its title and summary, and how
 * many annotations it carries.
 *
 * @remarks
 * The read-side counterpart of {@link CheckRunOutput}. It leaves out the
 * long-form `text` deliberately: it can run to 65535 bytes, and a caller
 * listing a commit's runs rarely wants it. Read the run's full output through
 * the typed request surface when you do.
 *
 * @public
 */
export class ReportedCheckRunOutput extends Schema.Class<ReportedCheckRunOutput>("ReportedCheckRunOutput")({
	/** The output's title; `null` when the run has none. */
	title: Schema.NullOr(Schema.String),
	/** The output's markdown summary; `null` when the run has none. */
	summary: Schema.NullOr(Schema.String),
	/** How many annotations the run carries (wire `annotations_count`). */
	annotationsCount: Schema.Int,
}) {}

/**
 * A check run as GitHub reports it.
 *
 * @remarks
 * Every field beyond the original five (the four required ones and
 * `externalId`) is optional, so a test double built with
 * `CheckRunRef.make({ id, name, url, status })` stays valid; a run decoded
 * from a GitHub response carries all of them, because GitHub always sends
 * them. A nullable field is `null` when GitHub reported `null`.
 *
 * **Three URLs, named apart.** `url` is the **web** URL (wire `html_url`, or
 * `""` when GitHub reported none), kept under that name so existing callers
 * read what they always read. `htmlUrl` is the same wire field with its
 * `null` preserved, `apiUrl` is the REST URL (wire `url`), and `detailsUrl`
 * is the integrator's own link (wire `details_url`).
 *
 * @public
 */
export class CheckRunRef extends Schema.Class<CheckRunRef>("CheckRunRef")({
	id: Schema.Int,
	name: Schema.String,
	/** The web URL (wire `html_url`), or `""` when GitHub reported none. See also `htmlUrl`. */
	url: Schema.String,
	/** The run's lifecycle phase. */
	status: CheckRunStatus,
	/**
	 * The integrator's own id for the run (wire `external_id`), when it has
	 * one. GitHub reports a run created without one as `null` or `""`; both
	 * leave this absent.
	 */
	externalId: Schema.optionalKey(Schema.String),
	/** The commit the run checks (wire `head_sha`). */
	headSha: Schema.optionalKey(Schema.String),
	/** The run's GraphQL node id (wire `node_id`). */
	nodeId: Schema.optionalKey(Schema.String),
	/** How the run finished; `null` until it completes. */
	conclusion: Schema.optionalKey(Schema.NullOr(ReportedCheckConclusion)),
	/** When the run started, as GitHub's ISO 8601 string; `null` for a run that has not. */
	startedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** When the run completed, as GitHub's ISO 8601 string; `null` for a run that has not. */
	completedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** The integrator's link for the run (wire `details_url`). */
	detailsUrl: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** The web URL (wire `html_url`), `null` preserved. */
	htmlUrl: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** The run's REST API URL (wire `url`). */
	apiUrl: Schema.optionalKey(Schema.String),
	/** The check suite the run belongs to (wire `check_suite.id`); `null` when GitHub reported none. */
	checkSuiteId: Schema.optionalKey(Schema.NullOr(Schema.Int)),
	/** The run's title, summary and annotation count. */
	output: Schema.optionalKey(ReportedCheckRunOutput),
}) {
	/**
	 * Whether the run was completed and then moved back to an open status: it
	 * is not `"completed"` and still carries a conclusion.
	 *
	 * @remarks
	 * Only a completion sets a conclusion, so an open run that has one was
	 * completed first. GitHub can leave a run this way, for good, when a PATCH
	 * that carries a status lands just after the completion (see
	 * {@link UpdateCheckRunOptions.status}). Complete the run again from the
	 * verdict you hold: nothing else closes it.
	 *
	 * `false` for a run built without a `conclusion`, such as a test double.
	 */
	get reopened(): boolean {
		return this.status !== "completed" && this.conclusion !== undefined && this.conclusion !== null;
	}
}

/**
 * Options for {@link CheckRunShape.create}.
 *
 * @public
 */
export interface CreateCheckRunOptions {
	/**
	 * The run's initial state. Defaults to `"in_progress"`, which also stamps
	 * `started_at`; a `"queued"` run has not started, so it carries none.
	 * Completing a run goes through {@link CheckRunShape.complete}.
	 */
	readonly status?: "queued" | "in_progress" | undefined;
	/**
	 * Your own id for the run (wire `external_id`), for
	 * {@link CheckRunShape.findByExternalId}. An empty string is treated as no
	 * id and not sent, since that lookup never matches `""`.
	 */
	readonly externalId?: string | undefined;
	/** Where the integrator's full details live (wire `details_url`). */
	readonly detailsUrl?: string | undefined;
	/**
	 * The run's initial rendered output (wire `output`), sent in the creating
	 * POST, so a queued run with a title and summary is one request rather than
	 * a create followed by an {@link CheckRunShape.update}. It is encoded as
	 * {@link CheckRunShape.update} encodes it, cut to GitHub's byte limits
	 * first. Omitted, the run has no output until a later write gives it one.
	 */
	readonly output?: CheckRunOutput | undefined;
	/**
	 * The run's buttons (wire `actions`), at most three; GitHub shows them once
	 * the run has completed. Omitted, the request carries no `actions` key; an
	 * empty list is sent as given.
	 */
	readonly actions?: CheckRunActions | undefined;
}

/**
 * Options for {@link CheckRunShape.update}.
 *
 * @public
 */
export interface UpdateCheckRunOptions {
	/**
	 * Move the run to `"queued"` or `"in_progress"`; `"in_progress"` also
	 * stamps `started_at`, as {@link CheckRunShape.create} does. Completing it
	 * goes through {@link CheckRunShape.complete}, which also records the
	 * conclusion.
	 *
	 * @remarks
	 * **On a run that has already completed, the status is usually ignored,
	 * and sometimes reopens the run.** GitHub's "Update a check run" reference
	 * covers neither; it lists the statuses with no restriction by the run's
	 * current state and documents only a 200. Both have been observed, and the
	 * write is never refused:
	 *
	 * - On a run completed some time before, GitHub answers 200 and the run
	 *   stays `"completed"`, its conclusion, `started_at` and `completed_at`
	 *   unchanged.
	 * - On a run completed about a second before, GitHub applied
	 *   `"in_progress"`. The run then read `status: "in_progress"` with its
	 *   conclusion still set and a `started_at` later than its `completed_at`,
	 *   and stayed that way. {@link CheckRunRef.reopened} tests for that shape.
	 *
	 * So do not rely on a completed run staying completed. A caller that
	 * holds the verdict completes the run again when the answer is reopened.
	 *
	 * **Everything else in the same PATCH is applied.** An `output` sent with
	 * the status overwrites the completed run's title and summary, so a late
	 * "started" write replaces a run's final report with its opening one.
	 * {@link CheckRunShape.updateIfOpen} skips the write on a completed run.
	 */
	readonly status?: "queued" | "in_progress" | undefined;
	/** Where the integrator's full details live (wire `details_url`). */
	readonly detailsUrl?: string | undefined;
	/**
	 * The run's buttons (wire `actions`), at most three; GitHub shows them once
	 * the run has completed. Omitted, the request carries no `actions` key; an
	 * empty list is sent as given.
	 */
	readonly actions?: CheckRunActions | undefined;
}

/**
 * What {@link CheckRunShape.updateIfOpen} did: whether it wrote, and the run
 * as GitHub reported it.
 *
 * @public
 */
export interface GuardedCheckRunUpdate {
	/**
	 * `true` when the run was open and the PATCH was sent; `false` when the
	 * read found it already `"completed"` and nothing was written.
	 */
	readonly updated: boolean;
	/**
	 * The run after the PATCH when `updated`, or the completed run the read
	 * found when not, so a caller mirroring the run needs no second read.
	 */
	readonly run: CheckRunRef;
}

/**
 * Options for {@link CheckRunShape.list}.
 *
 * @public
 */
export interface ListCheckRunsOptions {
	/** Only runs with this name (wire `check_name`). */
	readonly checkName?: string | undefined;
	/** Only runs created by this GitHub App (wire `app_id`). */
	readonly appId?: number | undefined;
	/**
	 * Only runs in this phase. GitHub filters on these three only; the
	 * Actions-reserved phases are not a filter it accepts.
	 */
	readonly status?: "queued" | "in_progress" | "completed" | undefined;
	/**
	 * `"latest"` (GitHub's default) answers only the newest run per name;
	 * `"all"` answers every run, re-runs included.
	 */
	readonly filter?: "latest" | "all" | undefined;
	/** How far to page. Unset, every page is read, 100 runs at a time. */
	readonly page?: PageOptions | undefined;
}

/**
 * Options for {@link CheckRunShape.complete}.
 *
 * @public
 */
export interface CompleteCheckRunOptions {
	/**
	 * Where the integrator's full details live (wire `details_url`) — for
	 * instance the workflow run that produced the verdict. Omitted, the run
	 * keeps whatever details URL it already had.
	 */
	readonly detailsUrl?: string | undefined;
	/**
	 * The run's buttons (wire `actions`), at most three; GitHub shows them once
	 * the run has completed. Omitted, the request carries no `actions` key; an
	 * empty list is sent as given.
	 */
	readonly actions?: CheckRunActions | undefined;
}

/**
 * Conclude the surrounding {@link CheckRunShape.withCheckRun} explicitly.
 *
 * @remarks
 * **Recording, not sending.** The call stores the verdict; the bracket's
 * finalizer writes it exactly once, on whichever path `use` leaves by. That is
 * what makes an explicit conclusion survive a later failure or an interrupt,
 * and what keeps the completion a single request no matter how many times this
 * is called. Calling it twice keeps the **last** verdict.
 *
 * Its error channel is `never` because the finalizer owns the reporting: a
 * caller that could observe a failed `complete` here would have to decide what
 * to do about it while already on the way out.
 *
 * Omit `output` to conclude without touching the run's rendered output —
 * whatever the last {@link CheckRunShape.update} wrote stays. `options` are
 * {@link CheckRunShape.complete}'s: a details URL and the run's buttons.
 *
 * @public
 */
export type ConcludeCheckRun = (
	conclusion: (typeof CheckConclusion.literals)[number],
	output?: CheckRunOutput,
	options?: CompleteCheckRunOptions,
) => Effect.Effect<void>;

/**
 * Create, update and conclude GitHub check runs on a commit, including a
 * bracket that always concludes the run.
 *
 * @remarks
 * Every member resolves the target repository from the `Repo` service in `R`.
 *
 * @public
 */
export interface CheckRunShape {
	/** Start a check run against a commit: in progress, unless `options.status` queues it. */
	readonly create: (
		name: string,
		headSha: string,
		options?: CreateCheckRunOptions,
	) => Effect.Effect<CheckRunRef, GitHubError.GitHubError, Repo>;
	readonly get: (id: number) => Effect.Effect<CheckRunRef, GitHubError.GitHubError, Repo>;
	/**
	 * Update an in-flight run: its output, its status, its details URL, or any
	 * combination. Answers the run as GitHub reports it after the PATCH.
	 *
	 * @remarks
	 * Omit `output` (pass `undefined`) to change only the status or details
	 * URL: no `output` key is sent, so the run keeps the output it has. That is
	 * how a queued run moves to `"in_progress"` without rewriting its output.
	 *
	 * `update(id)` with neither still sends **one** PATCH, carrying nothing but
	 * the run's coordinates. GitHub accepts it and changes nothing; it is not
	 * skipped, so every call is one request and a caller's error handling sees
	 * a missing run or a revoked token the same way either way.
	 *
	 * **An answer that cannot be read fails `kind: "decode"` after the update
	 * has landed.** Catch that kind where the write is all you need, and do not
	 * send the update again because of it.
	 *
	 * A 404 is retried three times over 1.75s, as for `complete`: GitHub can
	 * answer 404 for a run created moments earlier.
	 *
	 * **On a completed run.** The status is usually ignored, and can reopen a
	 * run completed a moment before; an `output` is written over the final one
	 * either way (see {@link UpdateCheckRunOptions.status}). The answer is then
	 * the still-completed run, or a reopened one ({@link CheckRunRef.reopened}).
	 * This member does not check; use {@link CheckRunShape.updateIfOpen} to
	 * leave a finished run alone.
	 */
	readonly update: (
		id: number,
		output?: CheckRunOutput,
		options?: UpdateCheckRunOptions,
	) => Effect.Effect<CheckRunRef, GitHubError.GitHubError, Repo>;
	/**
	 * {@link CheckRunShape.update}, skipped when the run has already
	 * completed.
	 *
	 * @remarks
	 * Reads the run first (`GET`), and sends the same PATCH `update` would
	 * only when the run's status is not `"completed"`. The answer says which
	 * happened and carries the run either way: the PATCH's response when it
	 * wrote, or the completed run the read found when it skipped.
	 *
	 * It protects a completed run's final output from a late write. GitHub
	 * writes an `output` sent with a status it ignores (see
	 * {@link UpdateCheckRunOptions.status}), so a late "started" event arriving
	 * after the completion would replace the run's verdict text with its
	 * opening text.
	 *
	 * **The guard narrows the race; it cannot close it.** A read then a write is
	 * two requests and GitHub offers no conditional update for check runs, so a
	 * completion landing between the read and the PATCH is still overwritten
	 * by it. Treat `updated: true` as "the run was open when read", not as
	 * proof nothing completed it since.
	 *
	 * **That race can reopen the run.** When the completion lands between the
	 * read and a PATCH that carries a status, GitHub can apply the status: the
	 * answer is then an open run that still has its conclusion, and the run
	 * stays in progress for good. Test the answer with
	 * {@link CheckRunRef.reopened}, and complete the run again from the verdict
	 * you hold when it is `true`.
	 *
	 * Both requests retry a 404 three times over 1.75s, as `update` does, for a
	 * run created moments earlier. Costs one request more than `update`.
	 */
	readonly updateIfOpen: (
		id: number,
		output?: CheckRunOutput,
		options?: UpdateCheckRunOptions,
	) => Effect.Effect<GuardedCheckRunUpdate, GitHubError.GitHubError, Repo>;
	/**
	 * The check runs on a commit, newest per name unless `options.filter` is
	 * `"all"`.
	 *
	 * @remarks
	 * `ref` is a commit SHA, a branch name or a tag name. Every page is read
	 * unless `options.page` bounds the walk, so a filter that matches past
	 * page one is still answered in full.
	 */
	readonly list: (
		ref: string,
		options?: ListCheckRunsOptions,
	) => Effect.Effect<ReadonlyArray<CheckRunRef>, GitHubError.GitHubError, Repo>;
	/**
	 * The newest run on `headSha` named `name` whose external id is
	 * `externalId`; none when there is no such run.
	 *
	 * @remarks
	 * Lists every run of the commit filtered by name on GitHub's side
	 * (`filter: "all"`, not GitHub's default of only the latest run per name),
	 * paging through all of them, then matches `external_id` here; "newest" is
	 * the highest id.
	 * An empty `externalId` is none without a request: GitHub reports a run
	 * created without an external id as `""`, so matching on it would find
	 * every such run.
	 *
	 * To find several ids on one commit, use
	 * {@link CheckRunShape.findAllByExternalId}: one paged listing instead of
	 * one per id, under the same rules.
	 */
	readonly findByExternalId: (
		headSha: string,
		name: string,
		externalId: string,
	) => Effect.Effect<Option.Option<CheckRunRef>, GitHubError.GitHubError, Repo>;
	/**
	 * The newest run on `headSha` for each of `externalIds`, keyed by external
	 * id; an id no run carries has no entry.
	 *
	 * @remarks
	 * {@link CheckRunShape.findByExternalId}'s rules over **one** paged listing
	 * of the commit's runs (`filter: "all"`, every page) with **no** name
	 * filter, so a plan of several checks costs one walk rather than one per
	 * check. "Newest" is the highest id, and an empty id never matches: it is
	 * ignored, and when every id is empty (or none is given) the answer is an
	 * empty map with no request at all.
	 *
	 * With no name filter, an external id is matched across every check name
	 * on the commit; keep external ids unique per commit, or use
	 * `findByExternalId` to narrow by name. The map iterates in the order the
	 * ids were given, duplicates collapsed.
	 */
	readonly findAllByExternalId: (
		headSha: string,
		externalIds: ReadonlyArray<string>,
	) => Effect.Effect<ReadonlyMap<string, CheckRunRef>, GitHubError.GitHubError, Repo>;
	/**
	 * Finish a run, stamping `completed_at` from `Clock`. Answers the finished
	 * run as GitHub reports it after the PATCH.
	 *
	 * @remarks
	 * Omit `output` (pass `undefined`) to conclude without touching the run's
	 * rendered output; a given output is cut to GitHub's byte limits first.
	 * `options.detailsUrl` points the finished run somewhere, such as the
	 * workflow run that produced it, and `options.actions` gives it buttons.
	 *
	 * A 404 is retried three times over 1.75s (on `Clock`) before it fails:
	 * GitHub's checks API can answer 404 for a run created moments earlier.
	 * Every other failure follows the client's retry policy. A retry resends
	 * the first attempt's `completed_at`.
	 *
	 * On a run that has already completed, GitHub applies the new conclusion
	 * and output: completing twice rewrites the verdict rather than failing.
	 *
	 * **An answer that cannot be read fails `kind: "decode"` after the run has
	 * been concluded.** Catch that kind where the conclusion is all you need,
	 * and do not conclude the run again because of it.
	 * {@link CheckRunShape.withCheckRun} does not read the answer, so it never
	 * fails that way.
	 */
	readonly complete: (
		id: number,
		conclusion: (typeof CheckConclusion.literals)[number],
		output?: CheckRunOutput,
		options?: CompleteCheckRunOptions,
	) => Effect.Effect<CheckRunRef, GitHubError.GitHubError, Repo>;
	/**
	 * Run `use` inside a check run, concluding it however `use` exits.
	 *
	 * @remarks
	 * **Every exit concludes the run.** Left to itself the bracket
	 * concludes `"success"` on success, `"failure"` on a typed failure or a
	 * defect, and `"cancelled"` on an interrupt. A run left `in_progress` is
	 * never reaped by GitHub and blocks branch protection until someone deletes
	 * it by hand, so the finalizer is exit-aware rather than a `tap`/`tapError`
	 * pair — which fires on the first two only.
	 *
	 * **An interrupt while the run is being created waits up to ten seconds** for
	 * GitHub's answer. A run answered in that time is concluded `"cancelled"`
	 * without starting `use`. Otherwise the create is stopped and the interrupt
	 * goes through, and a run GitHub stored without answering in time stays
	 * `in_progress`.
	 *
	 * **After an interrupt the concluding request has 30 seconds**, retries
	 * included. Past them it is stopped, the interrupt goes through, and the run
	 * may stay `in_progress`. So an interrupt is held for 30 seconds at most, or
	 * for 40 when it arrives while the run is being created. When `use`
	 * succeeds or fails the request has no such limit, and an interrupt that
	 * arrives while it is under way waits for it.
	 *
	 * **`use` can override that verdict**, which is how the other four
	 * conclusions are reachable. `conclude` records one; a recorded verdict
	 * **wins on every exit path**, including failure and interruption, because
	 * how a check ran and how the surrounding program ended are different
	 * questions. A findings-derived `"neutral"` is the motivating case: the work
	 * ran fine and the result is advisory.
	 *
	 * Only the success path can fail the effect on the conclusion's behalf.
	 * Neither an interrupt nor an existing failure is replaced by whatever went
	 * wrong while reporting it.
	 *
	 * `use` keeps its own `R` and its own `A`, so the bracket composes with
	 * whatever services the wrapped work needs.
	 *
	 * @example
	 * ```ts
	 * import { CheckRun, CheckRunOutput } from "@effected/github";
	 * import { Effect } from "effect";
	 *
	 * const lintWithCheck = (sha: string) =>
	 *   Effect.gen(function* () {
	 *     const check = yield* CheckRun;
	 *     return yield* check.withCheckRun("lint", sha, (_id, conclude) =>
	 *       Effect.gen(function* () {
	 *         const findings = 3; // run the linter here
	 *         // An advisory result: record "neutral" instead of the default "success".
	 *         yield* conclude(
	 *           "neutral",
	 *           CheckRunOutput.make({ title: "lint", summary: `${findings} findings` }),
	 *         );
	 *         return findings;
	 *       }),
	 *     );
	 *   });
	 * ```
	 */
	readonly withCheckRun: <A, E, R>(
		name: string,
		headSha: string,
		use: (id: number, conclude: ConcludeCheckRun) => Effect.Effect<A, E, R>,
	) => Effect.Effect<A, E | GitHubError.GitHubError, R | Repo>;
}

/**
 * Create, update and conclude GitHub check runs, including the
 * {@link CheckRunShape.withCheckRun} bracket that concludes its run on every exit.
 *
 * @remarks
 * Provide it with {@link CheckRun.layer}, which needs a `GitHubClient`; each
 * method also needs a `Repo` in `R`.
 *
 * @public
 */
export class CheckRun extends Context.Service<CheckRun, CheckRunShape>()("@effected/github/CheckRun") {
	/** The live service, built over a `GitHubClient`. */
	static readonly layer: Layer.Layer<CheckRun, never, GitHubClient> = Layer.effect(
		this,
		Effect.map(GitHubClient, (client) => make(client)),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<CheckRunShape> = {}): CheckRunShape => ({
		create: overrides.create ?? (() => dies("create")),
		get: overrides.get ?? (() => dies("get")),
		update: overrides.update ?? (() => dies("update")),
		updateIfOpen: overrides.updateIfOpen ?? (() => dies("updateIfOpen")),
		list: overrides.list ?? (() => dies("list")),
		findByExternalId: overrides.findByExternalId ?? (() => dies("findByExternalId")),
		findAllByExternalId: overrides.findAllByExternalId ?? (() => dies("findAllByExternalId")),
		complete: overrides.complete ?? (() => dies("complete")),
		withCheckRun: overrides.withCheckRun ?? (() => dies("withCheckRun")),
	});

	/** {@link CheckRun.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<CheckRunShape> = {}): Layer.Layer<CheckRun> =>
		Layer.succeed(CheckRun, CheckRun.makeTest(overrides));
}

const dies = unstubbed("CheckRun.makeTest");

const wireOutput = (output: CheckRunOutput) => {
	const capped = output.truncated();
	return {
		title: capped.title,
		summary: capped.summary,
		...(capped.text !== undefined ? { text: capped.text } : {}),
		...(capped.annotations !== undefined
			? {
					annotations: capped.annotations.map((annotation) => ({
						path: annotation.path,
						start_line: annotation.startLine,
						end_line: annotation.endLine,
						annotation_level: annotation.level,
						message: annotation.message,
						...(annotation.title !== undefined ? { title: annotation.title } : {}),
					})),
				}
			: {}),
	};
};

/** The `actions` key of a request body, or no key at all when the caller gave none. */
const wireActions = (actions: CheckRunActions | undefined) =>
	actions === undefined
		? {}
		: { actions: actions.map(({ label, description, identifier }) => ({ label, description, identifier })) };

/** A verdict `use` recorded through {@link ConcludeCheckRun}. */
interface RecordedConclusion {
	readonly conclusion: (typeof CheckConclusion.literals)[number];
	readonly output: CheckRunOutput | undefined;
	readonly options?: CompleteCheckRunOptions | undefined;
}

/**
 * How long an interrupted bracket still waits for GitHub's answer to the
 * create, for the id it needs to conclude the run.
 */
const CREATE_GRACE = Duration.seconds(10);

/**
 * How long an interrupted bracket waits for GitHub to answer the write that
 * concludes the run, the client's retries included.
 */
const CONCLUDE_GRACE = Duration.seconds(30);

/**
 * What the bracket concludes when `use` recorded nothing.
 *
 * @remarks
 * **Exit-aware, because a `tap`/`tapError` pair is not.** Those two fire on
 * success and on a *typed* failure; an interrupted `use` — a cancelled
 * workflow, a job timeout, a losing branch of a race — and a defect hit
 * neither, and the run stayed `in_progress` forever. GitHub never reaps such a
 * run, so it blocks branch protection until a human deletes it by hand.
 */
const defaultConclusion = <A, E>(name: string, exit: Exit.Exit<A, E>): RecordedConclusion => {
	if (Exit.isSuccess(exit)) {
		return {
			conclusion: "success",
			output: CheckRunOutput.make({ title: name, summary: "Completed successfully." }),
		};
	}
	const cancelled = Cause.hasInterruptsOnly(exit.cause);
	return {
		conclusion: cancelled ? "cancelled" : "failure",
		output: CheckRunOutput.make({
			title: name,
			summary: cancelled ? "Cancelled before completion." : "Failed.",
		}),
	};
};

/** The completing PATCH with its answer left unread: what the bracket's finalizer sends. */
type SettleCheckRun = (
	id: number,
	conclusion: (typeof CheckConclusion.literals)[number],
	output?: CheckRunOutput,
	options?: CompleteCheckRunOptions,
) => Effect.Effect<void, GitHubError.GitHubError, Repo>;

/**
 * Conclude a bracketed run: the verdict `use` recorded, or the exit's default.
 *
 * @remarks
 * **`recorded` wins on every exit path**, including failure and interruption.
 * How the *check* ran and how the surrounding *program* ended are different
 * questions, and only `use` knows the first one — a findings-derived
 * `"neutral"` must not be overwritten by a `"cancelled"` just because the job
 * was torn down afterwards.
 *
 * It runs in a finalizer, **uninterruptibly**, which is what lets the concluding
 * request survive the interrupt that triggered it. Somebody waits for that
 * interrupt to go through, so an exit that holds one waits
 * {@link CONCLUDE_GRACE} at most and then stops the request. An exit without one
 * waits as long as the request takes.
 *
 * Only the success path keeps the error channel: failing to record a success
 * is a real failure the caller should see. On the other paths the call is
 * ignored, because neither an interrupt nor an existing failure should be
 * replaced by whatever went wrong while reporting it — and that choice is the
 * **exit's**, independent of whose verdict is being written.
 */
const concludeFor = <A, E>(
	name: string,
	id: number,
	exit: Exit.Exit<A, E>,
	recorded: RecordedConclusion | undefined,
	settle: SettleCheckRun,
): Effect.Effect<void, GitHubError.GitHubError, Repo> => {
	const settled = recorded ?? defaultConclusion(name, exit);
	const write = settle(id, settled.conclusion, settled.output, settled.options);
	if (Exit.isSuccess(exit)) return write;
	return Exit.hasInterrupts(exit) ? withinGrace(Effect.ignore(write)) : Effect.ignore(write);
};

/**
 * `write`, stopped once {@link CONCLUDE_GRACE} has passed.
 *
 * @remarks
 * On a fiber of its own, because a finalizer is uninterruptible and a timeout
 * cannot stop what is. A child, and ended here, so it never outlives the bracket.
 */
const withinGrace = <R>(write: Effect.Effect<void, never, R>): Effect.Effect<void, never, R> =>
	Effect.gen(function* () {
		const writing = yield* Effect.forkChild(write, { startImmediately: true });
		const ended = yield* Effect.timeoutOption(Fiber.await(writing), CONCLUDE_GRACE);
		return yield* Option.isSome(ended) ? ended.value : Fiber.interrupt(writing);
	});

const decodeRef = Schema.decodeUnknownEffect(CheckRunRef);

/**
 * The external ids a lookup can match, in the order given, duplicates
 * collapsed: every id but `""`.
 *
 * @remarks
 * GitHub reports a run created without an external id as `""`, so matching on
 * it would find every such run. Shared by
 * {@link CheckRunShape.findByExternalId} and
 * {@link CheckRunShape.findAllByExternalId}, which both skip the request when
 * nothing is left.
 */
const matchableIds = (externalIds: ReadonlyArray<string>): ReadonlySet<string> =>
	new Set(externalIds.filter((externalId) => externalId !== ""));

/**
 * The newest run per wanted external id, from a commit's listing: the one rule
 * {@link CheckRunShape.findByExternalId} and
 * {@link CheckRunShape.findAllByExternalId} share, so the two cannot drift.
 *
 * @remarks
 * "Newest" is the highest id. `wanted` comes from {@link matchableIds}, so a
 * run with no external id (`null`, absent or `""`) never matches. Raw runs
 * rather than decoded ones, so only the winners are decoded and a malformed
 * run nobody asked for fails nothing.
 */
const newestByExternalId = <Run extends { readonly id: number | bigint; readonly external_id?: string | null }>(
	runs: ReadonlyArray<Run>,
	wanted: ReadonlySet<string>,
): ReadonlyMap<string, Run> => {
	const newest = new Map<string, Run>();
	for (const run of runs) {
		// `wanted` never holds "", so a run with no external id never matches.
		const externalId = run.external_id ?? "";
		if (!wanted.has(externalId)) continue;
		const held = newest.get(externalId);
		if (held === undefined || numericId(run.id) > numericId(held.id)) newest.set(externalId, run);
	}
	return newest;
};

/**
 * The fields of GitHub's check-run payload this package projects.
 *
 * @remarks
 * Structural rather than octokit's generated type, so every route that
 * answers a run (create, get, PATCH, and an item of the commit listing)
 * satisfies it without a cast. Fields are optional here because a
 * hand-written fixture may omit them; whatever is present is decoded.
 */
interface RawCheckRun {
	readonly id: number | bigint;
	readonly name: string;
	readonly status: string;
	readonly html_url?: string | null;
	readonly external_id?: string | null;
	readonly head_sha?: string;
	readonly node_id?: string;
	readonly url?: string;
	readonly details_url?: string | null;
	readonly conclusion?: string | null;
	readonly started_at?: string | null;
	readonly completed_at?: string | null;
	readonly check_suite?: { readonly id: number | bigint } | null;
	readonly output?: {
		readonly title?: string | null;
		readonly summary?: string | null;
		readonly annotations_count?: number;
	} | null;
}

/** Whether a wire value is an object whose fields can be read. */
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/**
 * A nested wire object's fields, renamed for the schema, or the value itself
 * when it is not an object.
 *
 * @remarks
 * Handing the raw value through is what keeps a malformed response typed: a
 * `null` `output` (which GitHub's schema forbids) reaches the decoder and fails
 * as `decode` instead of throwing a `TypeError` while its fields are read,
 * which would be a defect escaping every `GitHubError` handler.
 */
const nested = (value: unknown, project: (record: Record<string, unknown>) => unknown): unknown =>
	isRecord(value) ? project(value) : value;

/**
 * Project a check-run response onto {@link CheckRunRef}, **decoding** it.
 *
 * @remarks
 * Decoded rather than built with `make`, which throws: a response missing a
 * field (a hand-written double, or GitHub changing shape) is input, and input
 * failures are a typed `decode` `GitHubError` naming the operation rather than
 * a defect. That includes a status or conclusion outside the literal sets:
 * GitHub adding one fails the read loudly instead of passing an unknown
 * string to a caller's exhaustive switch.
 */
const refOf = (operation: string, raw: RawCheckRun): Effect.Effect<CheckRunRef, GitHubError.GitHubError> =>
	// A run that is not an object (a `null` list item, say) goes to the decoder
	// as it is, so it fails typed rather than throwing while `id` is read.
	decodeRef(
		!isRecord(raw as unknown)
			? raw
			: {
					id: numericId(raw.id),
					name: raw.name,
					url: raw.html_url ?? "",
					status: raw.status,
					// null, absent and "" all mean the run has no external id.
					...(raw.external_id ? { externalId: raw.external_id } : {}),
					...(raw.head_sha !== undefined ? { headSha: raw.head_sha } : {}),
					...(raw.node_id !== undefined ? { nodeId: raw.node_id } : {}),
					...(raw.conclusion !== undefined ? { conclusion: raw.conclusion } : {}),
					...(raw.started_at !== undefined ? { startedAt: raw.started_at } : {}),
					...(raw.completed_at !== undefined ? { completedAt: raw.completed_at } : {}),
					...(raw.details_url !== undefined ? { detailsUrl: raw.details_url } : {}),
					...(raw.html_url !== undefined ? { htmlUrl: raw.html_url } : {}),
					...(raw.url !== undefined ? { apiUrl: raw.url } : {}),
					...(raw.check_suite !== undefined
						? {
								checkSuiteId: nested(raw.check_suite, (suite) =>
									typeof suite.id === "number" || typeof suite.id === "bigint" ? numericId(suite.id) : suite.id,
								),
							}
						: {}),
					...(raw.output !== undefined
						? {
								output: nested(raw.output, (output) => ({
									title: output.title,
									summary: output.summary,
									annotationsCount: output.annotations_count,
								})),
							}
						: {}),
				},
	).pipe(
		Effect.catchTag("SchemaError", (error) =>
			Effect.fail(GitHubError.decodeFailed(operation, "GitHub returned an unexpected check run", error)),
		),
	);

/**
 * Retry a check-run request that GitHub answered 404, three times over 1.75s.
 *
 * @remarks
 * GitHub's checks API reads after writes from a replica, so a request sent
 * within about a second of the POST that created the run can 404 on a run
 * that exists. The client's `RetryPolicy` never retries a 404, rightly
 * for every other route, so this one is scoped to the two check-run PATCH
 * routes and the read `updateIfOpen` makes before its PATCH. The waits
 * (250ms, 500ms, 1s) run on `Clock`, so `TestClock` drives them, and a
 * genuinely wrong id still fails with its original 404, 1.75s later.
 */
const retryStaleNotFound = <A, R>(
	self: Effect.Effect<A, GitHubError.GitHubError, R>,
): Effect.Effect<A, GitHubError.GitHubError, R> =>
	Effect.retry(self, {
		schedule: Schedule.exponential(Duration.millis(250)),
		times: 3,
		while: (error) => error.kind === "notFound",
	});

/** The current time as GitHub's ISO 8601 timestamp, from `Clock` so `TestClock` drives it. */
const isoNow = Effect.map(DateTime.now, DateTime.formatIso);

const make = (client: GitHubClient["Service"]): CheckRunShape => {
	const create = Effect.fn("effected.github.CheckRun.create")(function* (
		name: string,
		headSha: string,
		options?: CreateCheckRunOptions,
	) {
		const { owner, repo } = yield* Repo;
		const status = options?.status ?? "in_progress";
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.checkName]: name,
			[Attr.headSha]: headSha,
			[Attr.checkStatus]: status,
		});
		const created = yield* client.request("POST /repos/{owner}/{repo}/check-runs", {
			owner,
			repo,
			name,
			head_sha: headSha,
			status,
			...(status === "in_progress" ? { started_at: yield* isoNow } : {}),
			// An empty id is no id: findByExternalId never matches "", so sending one
			// would create a run that lookup can never find.
			...(options?.externalId ? { external_id: options.externalId } : {}),
			...(options?.detailsUrl !== undefined ? { details_url: options.detailsUrl } : {}),
			...(options?.output !== undefined ? { output: wireOutput(options.output) } : {}),
			...wireActions(options?.actions),
		});
		return yield* refOf("CheckRun.create", created);
	}, SpanSeal.seal);

	/**
	 * The completing PATCH, whose response `read` turns into the answer.
	 *
	 * @remarks
	 * `complete` decodes the response and can fail on an unexpected one. `settle`
	 * discards it: it runs inside the bracket's finalizer, and a run GitHub has
	 * already concluded must not fail the program over a field it did not ask to
	 * read.
	 */
	const completeWith = Effect.fn("effected.github.CheckRun.complete")(function* <A>(
		read: (raw: RawCheckRun) => Effect.Effect<A, GitHubError.GitHubError>,
		id: number,
		conclusion: (typeof CheckConclusion.literals)[number],
		output: CheckRunOutput | undefined,
		options: CompleteCheckRunOptions | undefined,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.checkRunId]: id,
			[Attr.conclusion]: conclusion,
		});
		// Built once, so a retried PATCH keeps the first attempt's completed_at.
		const body = {
			owner,
			repo,
			check_run_id: id,
			status: "completed",
			conclusion,
			completed_at: yield* isoNow,
			...(output !== undefined ? { output: wireOutput(output) } : {}),
			...(options?.detailsUrl !== undefined ? { details_url: options.detailsUrl } : {}),
			...wireActions(options?.actions),
		} as const;
		const raw = yield* retryStaleNotFound(
			client.request("PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}", body),
		);
		return yield* read(raw);
	}, SpanSeal.seal);

	const complete: CheckRunShape["complete"] = (id, conclusion, output, options) =>
		completeWith((raw) => refOf("CheckRun.complete", raw), id, conclusion, output, options);

	const settle: SettleCheckRun = (id, conclusion, output, options) =>
		completeWith(() => Effect.void, id, conclusion, output, options);

	/** The updating PATCH, answering GitHub's raw response; `update` and `updateIfOpen` send the same one. */
	const updatePatch = (id: number, output: CheckRunOutput | undefined, options: UpdateCheckRunOptions | undefined) =>
		Effect.gen(function* () {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.checkRunId]: id });
			const body = {
				owner,
				repo,
				check_run_id: id,
				// Omitted, not sent: the run keeps the output it already has.
				...(output !== undefined ? { output: wireOutput(output) } : {}),
				...(options?.status !== undefined ? { status: options.status } : {}),
				...(options?.status === "in_progress" ? { started_at: yield* isoNow } : {}),
				...(options?.detailsUrl !== undefined ? { details_url: options.detailsUrl } : {}),
				...wireActions(options?.actions),
			};
			return yield* retryStaleNotFound(client.request("PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}", body));
		});

	/** The run's raw state, read by id. */
	const getRaw = (id: number) =>
		Effect.gen(function* () {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.checkRunId]: id });
			return yield* client.request("GET /repos/{owner}/{repo}/check-runs/{check_run_id}", {
				owner,
				repo,
				check_run_id: id,
			});
		});

	/** Every run on a commit, every page, raw; `filter: "all"` so an older run is not hidden behind a newer one. */
	const listAllRaw = (owner: string, repo: string, headSha: string, name?: string) =>
		client.paginate("GET /repos/{owner}/{repo}/commits/{ref}/check-runs", {
			owner,
			repo,
			ref: headSha,
			...(name !== undefined ? { check_name: name } : {}),
			// The default, `latest`, returns only the newest run per name, which
			// hides an older run that carries the wanted external id.
			filter: "all",
		});

	return {
		create,
		complete,

		get: Effect.fn("effected.github.CheckRun.get")(function* (id: number) {
			return yield* refOf("CheckRun.get", yield* getRaw(id));
		}, SpanSeal.seal),

		update: Effect.fn("effected.github.CheckRun.update")(function* (
			id: number,
			output?: CheckRunOutput,
			options?: UpdateCheckRunOptions,
		) {
			return yield* refOf("CheckRun.update", yield* updatePatch(id, output, options));
		}, SpanSeal.seal),

		updateIfOpen: Effect.fn("effected.github.CheckRun.updateIfOpen")(function* (
			id: number,
			output?: CheckRunOutput,
			options?: UpdateCheckRunOptions,
		) {
			// The read retries a 404 as the PATCH does: a run created moments
			// earlier can 404 on either route.
			const current = yield* refOf("CheckRun.updateIfOpen", yield* retryStaleNotFound(getRaw(id)));
			yield* Effect.annotateCurrentSpan({ [Attr.checkStatus]: current.status });
			if (current.status === "completed") return { updated: false, run: current };
			// Not atomic: a completion landing between the read and this PATCH is
			// still overwritten. GitHub offers no conditional check-run update.
			const run = yield* refOf("CheckRun.updateIfOpen", yield* updatePatch(id, output, options));
			return { updated: true, run };
		}, SpanSeal.seal),

		list: Effect.fn("effected.github.CheckRun.list")(function* (ref: string, options?: ListCheckRunsOptions) {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.ref]: ref });
			const runs = yield* client.paginate(
				"GET /repos/{owner}/{repo}/commits/{ref}/check-runs",
				{
					owner,
					repo,
					ref,
					...(options?.checkName !== undefined ? { check_name: options.checkName } : {}),
					...(options?.appId !== undefined ? { app_id: options.appId } : {}),
					...(options?.status !== undefined ? { status: options.status } : {}),
					...(options?.filter !== undefined ? { filter: options.filter } : {}),
				},
				options?.page,
			);
			return yield* Effect.forEach(runs, (run) => refOf("CheckRun.list", run));
		}, SpanSeal.seal),

		findByExternalId: Effect.fn("effected.github.CheckRun.findByExternalId")(function* (
			headSha: string,
			name: string,
			externalId: string,
		) {
			const wanted = matchableIds([externalId]);
			if (wanted.size === 0) return Option.none<CheckRunRef>();
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({
				[Attr.owner]: owner,
				[Attr.repo]: repo,
				[Attr.headSha]: headSha,
				[Attr.checkName]: name,
				[Attr.externalId]: externalId,
			});
			const runs = yield* listAllRaw(owner, repo, headSha, name);
			const newest = newestByExternalId(runs, wanted).get(externalId);
			return newest === undefined
				? Option.none<CheckRunRef>()
				: Option.some(yield* refOf("CheckRun.findByExternalId", newest));
		}, SpanSeal.seal),

		findAllByExternalId: Effect.fn("effected.github.CheckRun.findAllByExternalId")(function* (
			headSha: string,
			externalIds: ReadonlyArray<string>,
		) {
			const wanted = matchableIds(externalIds);
			const found = new Map<string, CheckRunRef>();
			if (wanted.size === 0) return found;
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({
				[Attr.owner]: owner,
				[Attr.repo]: repo,
				[Attr.headSha]: headSha,
				[Attr.lookupCount]: wanted.size,
			});
			const newest = newestByExternalId(yield* listAllRaw(owner, repo, headSha), wanted);
			// In the order the ids were given, decoding only the winners.
			for (const externalId of wanted) {
				const run = newest.get(externalId);
				if (run !== undefined) found.set(externalId, yield* refOf("CheckRun.findAllByExternalId", run));
			}
			return found;
		}, SpanSeal.seal),

		withCheckRun: <A, E, R>(
			name: string,
			headSha: string,
			use: (id: number, conclude: ConcludeCheckRun) => Effect.Effect<A, E, R>,
		) =>
			Effect.uninterruptibleMask((restore) =>
				Effect.gen(function* () {
					const recorded = yield* Ref.make<RecordedConclusion | undefined>(undefined);
					// On a fiber of its own, so that an interrupt of this one does not reach it: once GitHub has made the
					// run, only the answer names the id that can conclude it. A child, so it never outlives the bracket.
					const creating = yield* Effect.forkChild(create(name, headSha), { startImmediately: true });
					const run = yield* restore(Fiber.join(creating)).pipe(
						Effect.onInterrupt(() =>
							Effect.gen(function* () {
								yield* Effect.timeoutOption(Fiber.await(creating), CREATE_GRACE);
								// Ends a create still waiting for its answer, and does nothing to one that is done.
								yield* Fiber.interrupt(creating);
								const created = yield* Fiber.await(creating);
								if (Exit.isSuccess(created)) {
									yield* concludeFor(name, created.value.id, Exit.interrupt(), undefined, settle);
								}
							}),
						),
					);
					const conclude: ConcludeCheckRun = (conclusion, output, options) =>
						Ref.set(recorded, { conclusion, output, options });
					return yield* restore(Effect.suspend(() => use(run.id, conclude))).pipe(
						Effect.onExit((exit) =>
							Effect.flatMap(Ref.get(recorded), (chosen) => concludeFor(name, run.id, exit, chosen, settle)),
						),
					);
				}),
			),
	};
};
