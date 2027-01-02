import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { GitHubClient } from "./GitHubClient.js";
import * as GitHubError from "./GitHubError.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed, unstubbedRead } from "./internal/unstubbed.js";
import * as MergeMethod from "./MergeMethod.js";
import type { PageOptions } from "./PageOptions.js";
import { Repo } from "./Repo.js";
import type * as Rest from "./Rest.js";

/**
 * A ruleset, as listing returns it.
 *
 * @remarks
 * `source_type` is the field that matters and the one easiest to drop from a
 * projection: a repository's ruleset listing includes rulesets **inherited from
 * the organization**, and they are indistinguishable from the repository's own
 * without it.
 *
 * @public
 */
export interface Info {
	/** The ruleset's numeric id. */
	readonly id: number;
	/** The ruleset's name. */
	readonly name: string;
	/** `"Repository"` for the repository's own, `"Organization"` for an inherited one. */
	readonly source_type?: string | undefined;
}

/**
 * One actor allowed to bypass a ruleset.
 *
 * @public
 */
export interface BypassActor {
	/**
	 * The actor's numeric id, such as one from {@link Ruleset.Shape.teamId} or
	 * {@link Ruleset.Shape.roleId}.
	 *
	 * @remarks
	 * GitHub requires it for an `Integration`, a `RepositoryRole`, a `Team` and
	 * a `User`, wants `null` for a `DeployKey`, and ignores it for an
	 * `OrganizationAdmin`.
	 */
	readonly actor_id?: number | null | undefined;
	/** What kind of actor it is. */
	readonly actor_type: "Integration" | "OrganizationAdmin" | "RepositoryRole" | "Team" | "DeployKey" | "User";
	/**
	 * When it may bypass the ruleset; GitHub's default is `"always"`.
	 *
	 * @remarks
	 * `"pull_request"` is for pull requests only, and applies to branch rulesets
	 * and never to a `DeployKey`. `"exempt"` does not run the rules for the actor
	 * at all, and creates no bypass audit entry.
	 */
	readonly bypass_mode?: "always" | "pull_request" | "exempt" | undefined;
}

/**
 * What a ruleset write sends.
 *
 * @remarks
 * `conditions` and `rules` are open records: GitHub's rule vocabulary is
 * large, versioned and expanding, and pinning it here would date the package
 * rather than protect the caller. `bypass_actors` is typed, because its ids are
 * looked up, and a value that is not an id must not reach GitHub.
 *
 * @public
 */
export interface Payload {
	/** The ruleset's name, which `upsert` matches on. */
	readonly name: string;
	/** What it applies to: `"branch"`, `"tag"` or `"push"`. */
	readonly target: string;
	/** `"active"`, `"evaluate"` or `"disabled"`. */
	readonly enforcement: string;
	/** Which refs it applies to. Passed to GitHub as given. */
	readonly conditions?: unknown;
	/** The rules it enforces. Passed to GitHub as given. */
	readonly rules?: unknown;
	/** Actors allowed to bypass it. Passed to GitHub as given. */
	readonly bypass_actors?: ReadonlyArray<BypassActor> | undefined;
}

/**
 * Which ruleset a branch rule came from.
 *
 * @remarks
 * Every field is optional because GitHub's description marks them so; in
 * practice the branch-rules read sends all three.
 *
 * @public
 */
export class RuleOrigin extends Schema.Class<RuleOrigin>("RuleOrigin")({
	/** The id of the ruleset that holds the rule. */
	rulesetId: Schema.optionalKey(Schema.Int),
	/** The name of the ruleset's source: `"owner/repo"`, or the organization's login. */
	source: Schema.optionalKey(Schema.String),
	/** `"Repository"` or `"Organization"`, as GitHub spells it. */
	sourceType: Schema.optionalKey(Schema.String),
}) {}

/**
 * `creation`: only actors with bypass permission may create a matching ref.
 *
 * @public
 */
export class CreationRule extends Schema.TaggedClass<CreationRule>()("CreationRule", {
	type: Schema.Literal("creation"),
	origin: RuleOrigin,
}) {}

/**
 * `update`: only actors with bypass permission may update a matching ref.
 *
 * @public
 */
export class UpdateRule extends Schema.TaggedClass<UpdateRule>()("UpdateRule", {
	type: Schema.Literal("update"),
	origin: RuleOrigin,
	/** The branch may still pull changes from its upstream repository. `false` when GitHub sent no parameters. */
	updateAllowsFetchAndMerge: Schema.Boolean,
}) {}

/**
 * `deletion`: only actors with bypass permission may delete a matching ref.
 *
 * @public
 */
export class DeletionRule extends Schema.TaggedClass<DeletionRule>()("DeletionRule", {
	type: Schema.Literal("deletion"),
	origin: RuleOrigin,
}) {}

/**
 * `required_linear_history`: merge commits may not be pushed to a matching ref.
 *
 * @public
 */
export class RequiredLinearHistoryRule extends Schema.TaggedClass<RequiredLinearHistoryRule>()(
	"RequiredLinearHistoryRule",
	{
		type: Schema.Literal("required_linear_history"),
		origin: RuleOrigin,
	},
) {}

/**
 * `merge_queue`: changes merge through a merge queue.
 *
 * @remarks
 * Every setting is optional because GitHub's description makes the rule's
 * `parameters` optional. The merge method is the kit's lowercase
 * {@link MergeMethod.(MergeMethod:type)}; the grouping strategy keeps GitHub's capitals.
 *
 * @public
 */
export class MergeQueueRule extends Schema.TaggedClass<MergeQueueRule>()("MergeQueueRule", {
	type: Schema.Literal("merge_queue"),
	origin: RuleOrigin,
	/** How the queue merges each group, decoded from GitHub's capitals into the kit's lowercase {@link MergeMethod.(MergeMethod:type)}. */
	mergeMethod: Schema.optionalKey(MergeMethod.MergeMethod),
	/** `ALLGREEN`: every entry's merge commit must pass; `HEADGREEN`: only the group's head. */
	groupingStrategy: Schema.optionalKey(Schema.Literals(["ALLGREEN", "HEADGREEN"])),
	/** Minutes a required check may take before it counts as failed. */
	checkResponseTimeoutMinutes: Schema.optionalKey(Schema.Int),
	/** How many queued pull requests build at once. */
	maxEntriesToBuild: Schema.optionalKey(Schema.Int),
	/** The largest group merged together. */
	maxEntriesToMerge: Schema.optionalKey(Schema.Int),
	/** The smallest group merged together. */
	minEntriesToMerge: Schema.optionalKey(Schema.Int),
	/** Minutes the queue waits for the smallest group before merging a smaller one. */
	minEntriesToMergeWaitMinutes: Schema.optionalKey(Schema.Int),
}) {}

/**
 * `required_deployments`: the named environments must be deployed to before a
 * matching ref is updated.
 *
 * @public
 */
export class RequiredDeploymentsRule extends Schema.TaggedClass<RequiredDeploymentsRule>()("RequiredDeploymentsRule", {
	type: Schema.Literal("required_deployments"),
	origin: RuleOrigin,
	/** The environments. Empty when GitHub sent no parameters. */
	environments: Schema.Array(Schema.String),
}) {}

/**
 * `required_signatures`: commits pushed to a matching ref must carry verified
 * signatures.
 *
 * @public
 */
export class RequiredSignaturesRule extends Schema.TaggedClass<RequiredSignaturesRule>()("RequiredSignaturesRule", {
	type: Schema.Literal("required_signatures"),
	origin: RuleOrigin,
}) {}

/**
 * `pull_request`: changes reach a matching ref only through a pull request.
 *
 * @remarks
 * When GitHub sends the rule with no `parameters`, the count is `0` and every
 * flag `false`, which are GitHub's own defaults.
 *
 * @public
 */
export class PullRequestRule extends Schema.TaggedClass<PullRequestRule>()("PullRequestRule", {
	type: Schema.Literal("pull_request"),
	origin: RuleOrigin,
	/** Approving reviews required before the pull request can merge. */
	requiredApprovingReviewCount: Schema.Int,
	/** A new reviewable push dismisses earlier approvals. */
	dismissStaleReviewsOnPush: Schema.Boolean,
	/** A change to a file with a code owner needs that owner's approval. */
	requireCodeOwnerReview: Schema.Boolean,
	/** The latest reviewable push must be approved by someone other than its pusher. */
	requireLastPushApproval: Schema.Boolean,
	/** Every review thread must be resolved before the pull request can merge. */
	requiredReviewThreadResolution: Schema.Boolean,
	/** The merge methods allowed, when the rule restricts them. */
	allowedMergeMethods: Schema.optionalKey(Schema.Array(MergeMethod.MergeMethod)),
}) {}

/**
 * One status check a `required_status_checks` rule requires.
 *
 * @public
 */
export class RequiredStatusCheck extends Schema.Class<RequiredStatusCheck>("RequiredStatusCheck")({
	/** The check's context name, as it appears on the commit. */
	context: Schema.String,
	/** The GitHub App the check must come from, when the rule pins one. */
	integrationId: Schema.optionalKey(Schema.Int),
}) {}

/**
 * `required_status_checks`: the named checks must pass before a matching ref
 * is updated.
 *
 * @public
 */
export class RequiredStatusChecksRule extends Schema.TaggedClass<RequiredStatusChecksRule>()(
	"RequiredStatusChecksRule",
	{
		type: Schema.Literal("required_status_checks"),
		origin: RuleOrigin,
		/** The required checks. Empty when GitHub sent no parameters. */
		checks: Schema.Array(RequiredStatusCheck),
		/** A pull request must be tested against the latest base before it merges. */
		strict: Schema.Boolean,
		/** The rule does not apply when the ref is created. */
		doNotEnforceOnCreate: Schema.Boolean,
	},
) {}

/**
 * `non_fast_forward`: force pushes to a matching ref are refused.
 *
 * @public
 */
export class NonFastForwardRule extends Schema.TaggedClass<NonFastForwardRule>()("NonFastForwardRule", {
	type: Schema.Literal("non_fast_forward"),
	origin: RuleOrigin,
}) {}

/**
 * A rule type this package does not model, kept as GitHub sent it.
 *
 * @remarks
 * GitHub's rule vocabulary grows (file-path restrictions, code scanning,
 * Copilot review and the name patterns are all here), so an unmodelled type
 * decodes to this rather than failing the read. `type` is GitHub's rule type
 * and `parameters` its raw parameters, when it sent any.
 *
 * @public
 */
export class OtherBranchRule extends Schema.TaggedClass<OtherBranchRule>()("OtherBranchRule", {
	type: Schema.String,
	origin: RuleOrigin,
	parameters: Schema.optionalKey(Schema.Unknown),
}) {}

/**
 * One rule in force on a branch. Narrow on `_tag`.
 *
 * @public
 */
export type BranchRule =
	| CreationRule
	| UpdateRule
	| DeletionRule
	| RequiredLinearHistoryRule
	| MergeQueueRule
	| RequiredDeploymentsRule
	| RequiredSignaturesRule
	| PullRequestRule
	| RequiredStatusChecksRule
	| NonFastForwardRule
	| OtherBranchRule;

/**
 * What a branch's rules mean for someone about to push or open a pull request.
 *
 * @remarks
 * Built from {@link Ruleset.Shape.branchRules}'s answer with
 * {@link Ruleset.summaryFromRules}. It speaks for an actor **without**
 * bypass permission: the read does not say whether the caller can bypass a
 * ruleset. It also covers rulesets only; classic branch protection is a
 * separate API and does not appear here.
 *
 * @public
 */
export class BranchRulesSummary extends Schema.Class<BranchRulesSummary>("BranchRulesSummary")({
	/** A `merge_queue` rule applies. */
	mergeQueue: Schema.Boolean,
	/** A `required_signatures` rule applies. */
	signedCommits: Schema.Boolean,
	/**
	 * Some when a `pull_request` rule applies, carrying the approvals it needs:
	 * the largest `requiredApprovingReviewCount` across every such rule.
	 */
	pullRequest: Schema.Option(Schema.Struct({ approvals: Schema.Int })),
	/** Every required status check's context, de-duplicated, in the order GitHub listed them. */
	requiredChecks: Schema.Array(Schema.String),
	/**
	 * A direct push of a new commit to the branch is refused.
	 *
	 * @remarks
	 * `true` when any of these rule types applies, since each makes a plain
	 * `git push` of a commit made locally fail for an actor without bypass:
	 *
	 * - `pull_request`: changes must arrive through a pull request.
	 * - `merge_queue`: changes must merge through the queue.
	 * - `required_status_checks`: the checks must pass on another ref first.
	 * - `required_deployments`: the environments must be deployed to first.
	 * - `update`: only bypass actors may update the branch at all.
	 *
	 * The summary is conservative for the two conditional rules: GitHub does
	 * accept a push of a commit whose required checks already passed, or whose
	 * required environments already have a successful deployment of it,
	 * elsewhere. Read `requiredChecks`, or the `RequiredDeploymentsRule` in the
	 * rules themselves, to tell that case apart.
	 *
	 * `non_fast_forward`, `required_signatures`, `required_linear_history`,
	 * `creation` and `deletion` constrain a push without refusing every one, and
	 * an {@link Ruleset.OtherBranchRule} is never counted.
	 */
	directPushBlocked: Schema.Boolean,
}) {}

/**
 * Summarize a branch's rules.
 *
 * @remarks
 * **To cache a summary as JSON, encode it through `Schema.toCodecJson`.**
 * `pullRequest` is a `Schema.Option`, whose encoded side is the `Option`
 * value itself, so a plain `Schema.fromJsonString(Ruleset.BranchRulesSummary)`
 * writes it as `{"_id":"Option",…}` and then refuses to decode what it
 * wrote. `Schema.toCodecJson(Ruleset.BranchRulesSummary)` derives the canonical
 * JSON form, `{"_tag":"Some","value":{…}}` or `{"_tag":"None"}`, which
 * round-trips back to an equal `Ruleset.BranchRulesSummary`.
 *
 * @example
 * ```ts
 * import { Ruleset } from "@effected/github";
 * import { Effect, Schema } from "effect";
 *
 * const SummaryJson = Schema.fromJsonString(Schema.toCodecJson(Ruleset.BranchRulesSummary));
 *
 * const roundTrip = Effect.gen(function* () {
 *   const text = yield* Schema.encodeEffect(SummaryJson)(Ruleset.summaryFromRules([]));
 *   return yield* Schema.decodeEffect(SummaryJson)(text); // a Ruleset.BranchRulesSummary again
 * });
 * ```
 *
 * @public
 */
export const summaryFromRules = (rules: ReadonlyArray<BranchRule>): BranchRulesSummary => {
	let approvals: number | undefined;
	const checks = new Set<string>();
	let mergeQueue = false;
	let signedCommits = false;
	let directPushBlocked = false;
	for (const rule of rules) {
		switch (rule._tag) {
			case "MergeQueueRule":
				mergeQueue = true;
				directPushBlocked = true;
				break;
			case "RequiredSignaturesRule":
				signedCommits = true;
				break;
			case "PullRequestRule":
				approvals = Math.max(approvals ?? 0, rule.requiredApprovingReviewCount);
				directPushBlocked = true;
				break;
			case "RequiredStatusChecksRule":
				for (const check of rule.checks) checks.add(check.context);
				directPushBlocked = true;
				break;
			case "RequiredDeploymentsRule":
			case "UpdateRule":
				directPushBlocked = true;
				break;
		}
	}
	return BranchRulesSummary.make({
		mergeQueue,
		signedCommits,
		pullRequest: approvals === undefined ? Option.none() : Option.some({ approvals }),
		requiredChecks: [...checks],
		directPushBlocked,
	});
};

/**
 * Create or update, list and delete repository rulesets, and look up the team
 * and role ids their bypass actors need.
 *
 * @public
 */
export interface Shape {
	/**
	 * Create or update a ruleset, matched by name.
	 *
	 * @remarks
	 * A ruleset has **no natural key** on GitHub's side — only a numeric id
	 * assigned at creation — so this matches on `name`. Renaming a ruleset in a
	 * caller's configuration therefore creates a second one rather than renaming
	 * the first; removing the orphan is the caller's cleanup pass.
	 */
	readonly upsert: (payload: Payload) => Effect.Effect<void, GitHubError.GitHubError, Repo>;
	/** Every ruleset the repository sees, its own and the organization's. */
	readonly list: Effect.Effect<ReadonlyArray<Info>, GitHubError.GitHubError, Repo>;
	/** Remove one ruleset by id. */
	readonly delete: (rulesetId: number) => Effect.Effect<void, GitHubError.GitHubError, Repo>;

	/**
	 * A team's numeric id, for a bypass actor.
	 *
	 * @remarks
	 * Org-scoped, sourced from `Repo.owner` — the organization that owns the
	 * repository. A team in a *different* organization is not reachable here and
	 * should not be: `Repo` would be lying about the scope.
	 */
	readonly teamId: (slug: string) => Effect.Effect<number, GitHubError.GitHubError, Repo>;
	/**
	 * An organization role's numeric id, for a bypass actor.
	 *
	 * @remarks
	 * GitHub has no read by name, so this looks `name` up, exactly as GitHub
	 * spells it, in the roles of the organization that owns the repository.
	 * `Option.none()` means the organization has no role of that name. A list
	 * that cannot be read is a failure, never `none`: GitHub's 404 for it, such
	 * as for an owner that is no organization, is `kind: "notFound"`, and a 403
	 * for a missing permission is `kind: "unauthorized"`.
	 *
	 * Ids belong to one organization, predefined roles included, so never carry
	 * one to another. To show which names there are, read the list yourself:
	 * `GET /orgs/{org}/organization-roles`, with `GitHubClient.requestDecoded`.
	 *
	 * Unwrap the `Option` before the id goes into a {@link Ruleset.BypassActor}:
	 * its `actor_id` takes the number alone.
	 */
	readonly roleId: (name: string) => Effect.Effect<Option.Option<number>, GitHubError.GitHubError, Repo>;

	/**
	 * Every rule in force on a branch, from every active ruleset that applies.
	 *
	 * @remarks
	 * Reads `GET /repos/{owner}/{repo}/rules/branches/{branch}`, paginated, and
	 * decodes each entry into its rule class; a type this package does not
	 * model is kept as an {@link Ruleset.OtherBranchRule}. Rulesets in `evaluate` or
	 * `disabled` enforcement are not included, nor is classic branch
	 * protection. An empty array means no active rule applies. A branch that
	 * does not exist yet answers the rules whose conditions match its name, as
	 * GitHub reports them, so it is not always empty. Summarize the answer with
	 * {@link Ruleset.summaryFromRules}.
	 *
	 * **"Rules not checked" is a typed failure, not a transport one.** GitHub
	 * answers 404 when the token cannot see the repository and 403 when it may
	 * not read its rules; those fail `GitHubError` with `kind: "notFound"` and
	 * `kind: "unauthorized"`, while a network failure or 5xx is
	 * `kind: "transport"`. Recover the first two with
	 * `Effect.catchIf(GitHubError.hasKind("notFound", "unauthorized"), …)`.
	 * A known rule type whose parameters do not match GitHub's description fails
	 * `kind: "decode"`.
	 *
	 * Like every resource method, it reads its repository from `Repo` in `R`
	 * rather than taking one: provide {@link Ruleset.layer} over your client
	 * once, and `Repo.provide(ref)` per repository.
	 *
	 * @example
	 * ```ts
	 * import { GitHubClient, GitHubError, Repo, Ruleset } from "@effected/github";
	 * import { Effect, Option } from "effect";
	 *
	 * // From a GitHubClient to a summary, or none when the rules could not be read.
	 * const summaryOf = (ref: Repo.RepoRef, branch: string) =>
	 *   Effect.gen(function* () {
	 *     const rulesets = yield* Ruleset.Ruleset;
	 *     const rules = yield* rulesets.branchRules(branch);
	 *     return Option.some(Ruleset.summaryFromRules(rules));
	 *   }).pipe(
	 *     Repo.provide(ref),
	 *     Effect.catchIf(GitHubError.hasKind("notFound", "unauthorized"), () => Effect.succeed(Option.none())),
	 *     Effect.provide(Ruleset.layer),
	 *   );
	 *
	 * const program = summaryOf(Repo.makeRef("effect-ts", "effect"), "main").pipe(
	 *   Effect.provide(GitHubClient.layerFromConfig()),
	 * );
	 * ```
	 */
	readonly branchRules: (
		branch: string,
		options?: { readonly page?: PageOptions | undefined },
	) => Effect.Effect<ReadonlyArray<BranchRule>, GitHubError.GitHubError, Repo>;
}

/** The organization-roles response, which the generated route types do not describe. */
interface OrganizationRoles {
	readonly roles?: ReadonlyArray<{ readonly id: number; readonly name: string }>;
}

/**
 * Create or update, list and delete repository rulesets, and look up the team
 * and role ids their bypass actors need.
 *
 * @remarks
 * ## An inherited ruleset is never written to
 *
 * `GET /repos/{owner}/{repo}/rulesets` returns rulesets **inherited from the
 * organization** alongside the repository's own. Matching by name alone lets a
 * repository-scoped call issue a `PUT` against the organization's ruleset id —
 * rewriting policy for **every repository the organization owns**, from a caller
 * that never mentioned the organization.
 *
 * {@link Ruleset.Shape.upsert} filters on `source_type` before matching, so an
 * inherited ruleset can never be the target of a write.
 *
 * Provide it with {@link Ruleset.layer}, which needs a `GitHubClient`; each
 * member also needs a `Repo` in `R`. `list` is an `Effect` value, not a function.
 *
 * @example
 * ```ts
 * import { Ruleset } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const protectMain = Effect.gen(function* () {
 *   const rulesets = yield* Ruleset.Ruleset;
 *   yield* rulesets.upsert({
 *     name: "protect-main",
 *     target: "branch",
 *     enforcement: "active",
 *     conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
 *     rules: [{ type: "deletion" }],
 *   });
 * });
 * ```
 *
 * @public
 */
export class Ruleset extends Context.Service<Ruleset, Shape>()("@effected/github/Ruleset") {}

/**
 * The live service, built over a `GitHubClient`.
 *
 * @remarks
 * `(client) => make(client)` rather than `make`: a module constant is evaluated
 * while the module body is still evaluating, so naming a `const` declared
 * further down throws at import time with a clean typecheck.
 *
 * @public
 */
export const layer: Layer.Layer<Ruleset, never, GitHubClient> = Layer.effect(
	Ruleset,
	Effect.map(GitHubClient, (client) => make(client)),
);

/**
 * An in-memory double; an unstubbed member dies when run, naming itself.
 *
 * @public
 */
export const makeTest = (overrides: Partial<Shape> = {}): Shape => ({
	upsert: overrides.upsert ?? (() => dies("upsert")),
	list: overrides.list ?? unread("list"),
	delete: overrides.delete ?? (() => dies("delete")),
	teamId: overrides.teamId ?? (() => dies("teamId")),
	roleId: overrides.roleId ?? (() => dies("roleId")),
	branchRules: overrides.branchRules ?? (() => dies("branchRules")),
});

/**
 * {@link Ruleset.makeTest} behind a `Layer`.
 *
 * @public
 */
export const layerTest = (overrides: Partial<Shape> = {}): Layer.Layer<Ruleset> =>
	Layer.succeed(Ruleset, makeTest(overrides));

const dies = unstubbed("Ruleset.makeTest");
const unread = unstubbedRead("Ruleset.makeTest");

/** An inherited ruleset belongs to the organization and is not this repository's to write. */
const isOwnedByRepository = (ruleset: { readonly source_type?: string | undefined }): boolean =>
	ruleset.source_type !== "Organization";

/** One entry of the branch-rules answer, before its type is known. */
const WireBranchRule = Schema.Struct({
	type: Schema.String,
	parameters: Schema.optionalKey(Schema.Unknown),
	ruleset_id: Schema.optionalKey(Schema.Int),
	ruleset_source: Schema.optionalKey(Schema.String),
	ruleset_source_type: Schema.optionalKey(Schema.String),
});

const UpdateParameters = Schema.Struct({ update_allows_fetch_and_merge: Schema.Boolean });

const MergeQueueParameters = Schema.Struct({
	merge_method: Schema.optionalKey(MergeMethod.FromGitHub),
	grouping_strategy: Schema.optionalKey(Schema.Literals(["ALLGREEN", "HEADGREEN"])),
	check_response_timeout_minutes: Schema.optionalKey(Schema.Int),
	max_entries_to_build: Schema.optionalKey(Schema.Int),
	max_entries_to_merge: Schema.optionalKey(Schema.Int),
	min_entries_to_merge: Schema.optionalKey(Schema.Int),
	min_entries_to_merge_wait_minutes: Schema.optionalKey(Schema.Int),
});

const RequiredDeploymentsParameters = Schema.Struct({
	required_deployment_environments: Schema.Array(Schema.String),
});

const PullRequestParameters = Schema.Struct({
	required_approving_review_count: Schema.Int,
	dismiss_stale_reviews_on_push: Schema.Boolean,
	require_code_owner_review: Schema.Boolean,
	require_last_push_approval: Schema.Boolean,
	required_review_thread_resolution: Schema.Boolean,
	allowed_merge_methods: Schema.optionalKey(Schema.Array(MergeMethod.MergeMethod)),
});

const RequiredStatusChecksParameters = Schema.Struct({
	required_status_checks: Schema.Array(
		Schema.Struct({ context: Schema.String, integration_id: Schema.optionalKey(Schema.Int) }),
	),
	strict_required_status_checks_policy: Schema.Boolean,
	do_not_enforce_on_create: Schema.optionalKey(Schema.Boolean),
});

const BRANCH_RULES = "Ruleset.branchRules";

const decodeWire = Schema.decodeUnknownEffect(WireBranchRule);

/**
 * Decode one rule's `parameters` against its type's schema; absent parameters
 * are `undefined`, which each projection reads as GitHub's defaults.
 */
const parametersOf = <A, I>(
	schema: Schema.Codec<A, I>,
	rule: typeof WireBranchRule.Type,
): Effect.Effect<A | undefined, GitHubError.GitHubError> =>
	rule.parameters === undefined
		? Effect.succeed(undefined)
		: Schema.decodeUnknownEffect(schema)(rule.parameters).pipe(
				Effect.mapError((error) =>
					GitHubError.decodeFailed(BRANCH_RULES, `GitHub returned unexpected ${rule.type} rule parameters`, error),
				),
			);

/** The one conversion from GitHub's wire entry to a {@link Ruleset.BranchRule}. */
const projectRule = (raw: unknown): Effect.Effect<BranchRule, GitHubError.GitHubError> =>
	Effect.gen(function* () {
		const rule = yield* decodeWire(raw).pipe(
			Effect.mapError((error) =>
				GitHubError.decodeFailed(BRANCH_RULES, "GitHub returned an unexpected branch rule", error),
			),
		);
		const origin = RuleOrigin.make({
			...(rule.ruleset_id !== undefined ? { rulesetId: rule.ruleset_id } : {}),
			...(rule.ruleset_source !== undefined ? { source: rule.ruleset_source } : {}),
			...(rule.ruleset_source_type !== undefined ? { sourceType: rule.ruleset_source_type } : {}),
		});
		switch (rule.type) {
			case "creation":
				return CreationRule.make({ type: rule.type, origin });
			case "deletion":
				return DeletionRule.make({ type: rule.type, origin });
			case "required_linear_history":
				return RequiredLinearHistoryRule.make({ type: rule.type, origin });
			case "required_signatures":
				return RequiredSignaturesRule.make({ type: rule.type, origin });
			case "non_fast_forward":
				return NonFastForwardRule.make({ type: rule.type, origin });
			case "update": {
				const parameters = yield* parametersOf(UpdateParameters, rule);
				return UpdateRule.make({
					type: rule.type,
					origin,
					updateAllowsFetchAndMerge: parameters?.update_allows_fetch_and_merge ?? false,
				});
			}
			case "merge_queue": {
				const p = yield* parametersOf(MergeQueueParameters, rule);
				return MergeQueueRule.make({
					type: rule.type,
					origin,
					...(p?.merge_method !== undefined ? { mergeMethod: p.merge_method } : {}),
					...(p?.grouping_strategy !== undefined ? { groupingStrategy: p.grouping_strategy } : {}),
					...(p?.check_response_timeout_minutes !== undefined
						? { checkResponseTimeoutMinutes: p.check_response_timeout_minutes }
						: {}),
					...(p?.max_entries_to_build !== undefined ? { maxEntriesToBuild: p.max_entries_to_build } : {}),
					...(p?.max_entries_to_merge !== undefined ? { maxEntriesToMerge: p.max_entries_to_merge } : {}),
					...(p?.min_entries_to_merge !== undefined ? { minEntriesToMerge: p.min_entries_to_merge } : {}),
					...(p?.min_entries_to_merge_wait_minutes !== undefined
						? { minEntriesToMergeWaitMinutes: p.min_entries_to_merge_wait_minutes }
						: {}),
				});
			}
			case "required_deployments": {
				const parameters = yield* parametersOf(RequiredDeploymentsParameters, rule);
				return RequiredDeploymentsRule.make({
					type: rule.type,
					origin,
					environments: parameters?.required_deployment_environments ?? [],
				});
			}
			case "pull_request": {
				const p = yield* parametersOf(PullRequestParameters, rule);
				return PullRequestRule.make({
					type: rule.type,
					origin,
					requiredApprovingReviewCount: p?.required_approving_review_count ?? 0,
					dismissStaleReviewsOnPush: p?.dismiss_stale_reviews_on_push ?? false,
					requireCodeOwnerReview: p?.require_code_owner_review ?? false,
					requireLastPushApproval: p?.require_last_push_approval ?? false,
					requiredReviewThreadResolution: p?.required_review_thread_resolution ?? false,
					...(p?.allowed_merge_methods !== undefined ? { allowedMergeMethods: p.allowed_merge_methods } : {}),
				});
			}
			case "required_status_checks": {
				const p = yield* parametersOf(RequiredStatusChecksParameters, rule);
				return RequiredStatusChecksRule.make({
					type: rule.type,
					origin,
					checks: (p?.required_status_checks ?? []).map((check) =>
						RequiredStatusCheck.make({
							context: check.context,
							...(check.integration_id !== undefined ? { integrationId: check.integration_id } : {}),
						}),
					),
					strict: p?.strict_required_status_checks_policy ?? false,
					doNotEnforceOnCreate: p?.do_not_enforce_on_create ?? false,
				});
			}
			default:
				return OtherBranchRule.make({
					type: rule.type,
					origin,
					...(rule.parameters !== undefined ? { parameters: rule.parameters } : {}),
				});
		}
	});

const make = (client: GitHubClient["Service"]): Shape => {
	const upsert = Effect.fn("effected.github.Ruleset.upsert")(function* (payload: Payload) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.rulesetName]: payload.name });

		// Paginated, and this read is the existence check the create-vs-update
		// decision turns on. A truncated first page would make an existing
		// ruleset invisible past it and turn an update into a create.
		const existing = yield* client.paginate("GET /repos/{owner}/{repo}/rulesets", { owner, repo });

		// Repository-owned only. Without this filter a name match against an
		// inherited ruleset issues a PUT at the organization's id.
		const match = existing.find((ruleset) => ruleset.name === payload.name && isOwnedByRepository(ruleset));

		const body = {
			name: payload.name,
			target: payload.target,
			enforcement: payload.enforcement,
			...(payload.conditions !== undefined ? { conditions: payload.conditions } : {}),
			...(payload.rules !== undefined ? { rules: payload.rules } : {}),
			...(payload.bypass_actors !== undefined ? { bypass_actors: payload.bypass_actors } : {}),
		};

		if (match !== undefined) {
			// The body is an open record by design, so it cannot be narrowed to the
			// route's parameter union. The cast is on the BODY, never the route.
			yield* client.request("PUT /repos/{owner}/{repo}/rulesets/{ruleset_id}", {
				owner,
				repo,
				ruleset_id: match.id,
				...body,
			} as Rest.Params<"PUT /repos/{owner}/{repo}/rulesets/{ruleset_id}">);
			return;
		}

		yield* client.request("POST /repos/{owner}/{repo}/rulesets", {
			owner,
			repo,
			...body,
		} as Rest.Params<"POST /repos/{owner}/{repo}/rulesets">);
	}, SpanSeal.seal);

	const list = Effect.gen(function* () {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo });

		const rulesets = yield* client.paginate("GET /repos/{owner}/{repo}/rulesets", { owner, repo });
		return rulesets.map((ruleset): Info => ({ id: ruleset.id, name: ruleset.name, source_type: ruleset.source_type }));
	}).pipe(SpanSeal.seal, Effect.withSpan("effected.github.Ruleset.list"));

	const delete_ = Effect.fn("effected.github.Ruleset.delete")(function* (rulesetId: number) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.rulesetId]: rulesetId });

		yield* client.request("DELETE /repos/{owner}/{repo}/rulesets/{ruleset_id}", {
			owner,
			repo,
			ruleset_id: rulesetId,
		});
	}, SpanSeal.seal);

	const teamId = Effect.fn("effected.github.Ruleset.teamId")(function* (slug: string) {
		const { owner } = yield* Repo;
		// Annotated as `org`, not `owner`: the coordinate is reused and the
		// telemetry should say which meaning is in play.
		yield* Effect.annotateCurrentSpan({ [Attr.org]: owner, [Attr.teamSlug]: slug });

		const team = yield* client.request("GET /orgs/{org}/teams/{team_slug}", { org: owner, team_slug: slug });
		return team.id;
	}, SpanSeal.seal);

	const roleId = Effect.fn("effected.github.Ruleset.roleId")(function* (name: string) {
		const { owner } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.org]: owner, [Attr.roleName]: name });

		const data = yield* client.request("GET /orgs/{org}/organization-roles", { org: owner });
		const role = ((data as OrganizationRoles).roles ?? []).find((candidate) => candidate.name === name);
		return Option.map(Option.fromUndefinedOr(role), ({ id }) => id);
	}, SpanSeal.seal);

	const branchRules = Effect.fn("effected.github.Ruleset.branchRules")(function* (
		branch: string,
		options?: { readonly page?: PageOptions | undefined },
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.branch]: branch });

		const raw: ReadonlyArray<unknown> = yield* client.paginate(
			"GET /repos/{owner}/{repo}/rules/branches/{branch}",
			{ owner, repo, branch },
			options?.page,
		);
		return yield* Effect.forEach(raw, projectRule);
	}, SpanSeal.seal);

	return { upsert, list, delete: delete_, teamId, roleId, branchRules };
};
