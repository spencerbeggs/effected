---
type: Interface
title: "@effected/github resource services"
description: One context service per GitHub noun, turning typed endpoints into domain operations.
status: stable
x-okfit-kind: api
resource: ../../packages/github/src
tags: [bundle]
generated:
  by: "claude-code/opus-5.5"
  at: 2027-01-02T10:29:44Z
x-okfit-integrity:
  generated:
    body: e12ca5f35bcc17ce
---

# @effected/github resource services

The resource services are the package's domain half: one context service per
GitHub noun a consumer needs typed — repositories, git objects, issues and
pull requests, releases, check runs, and the configuration surfaces a fleet
writes — each turning a set of endpoints into an operation stated once. The
module names in `packages/github/src/` are the authority on which nouns
exist; an endpoint earns a resource method when a consumer needs it typed,
and everything else stays reachable through the typed request surface.

Every resource is a context service whose layer requires only the client and
whose methods each require [the repo coordinate](../modules/github.md#the-repo-coordinate),
so a scoped repository override is real rather than decorative. Every member
is an effect or a stream, every service ships a die-loudly test double, and
no resource retries — [the client owns that](github-errors-and-retry.md#one-retry-policy-driven-by-githubs-own-headers).
The mechanics they stand on — the route-keyed request, the escape hatch, and
the pagination engine — belong to [the REST client](github-rest-client.md);
package-wide framing is in [the `github` module](../modules/github.md).

## Upserts exist so consumers stop writing TOCTOU dances

Without a structured "already exists" discriminant, a consumer distinguishes
"someone else created it" from a real failure with a check-then-create-then-fetch
preamble — up to four round trips for one intent — or by string-matching the
message. `GitBranch.upsert` and `GitTag.upsert` are the answer: create, and
on an already-exists failure force-update. One round trip in the common
case, two in the raced one, and the recovery still resets rather than
inheriting a branch a concurrent creator rooted elsewhere. Prefer the upsert
over catching the discriminant yourself.

Absence is not an error: an existence check degrades a not-found to `false`,
and the option-returning read variants degrade it to none.

## Say-once is a different idempotence from say-again

`GitHubIssue.commentOnce` posts a marked comment once, and never edits it:
find the marker, or create it. The guarantee is idempotence across
sequential invocations — a re-run workflow, the motivating case — not mutual
exclusion across concurrent ones. It is the counterpart to
`PullRequestComment.upsert`, not a variant of it: an upsert edits in place,
which is right for a status comment that must converge on the current truth,
while a one-time announcement — "this shipped in release X" on the issue it
closed — must never be rewritten, since an edit either restates a fact that
was true when it was said, or re-notifies everyone watching.

The marker is the existence check, appended to the body in exactly the
spelling `upsert` uses, so a comment either member writes stays findable by
the other. `isCrossReferencedBy` is the obvious wrong guess: an issue
reached through `linkedIssues` is cross-referenced by construction, from the
moment the pull request named it, so the check is `true` before anything has
been said — only the marker answers "have I commented yet?". The lookup
paginates, for the same reason every list read on this package does: a
first-page-only check on a busy issue finds no marker and announces again.

The remaining race is named rather than implied away: GitHub offers no
conditional create, so two runs that both miss the marker both post. The
window is a page read wide and the failure is one duplicate comment,
documented on the member rather than papered over — a caller who needs
mutual exclusion must serialize externally. The result value is a
`CommentOnceResult` carrying `wrote` and the comment either way, so a caller
can report "already announced" without a second read.

## The hazard that costs production data

Never spell a rebase as an upsert to the target head followed by a commit.
Each call is correct and each is documented; the hazard is in their
sequence. Resetting a release branch to its base makes an open pull request
from that branch have an empty diff, and GitHub auto-closes a pull request
in that state — see
[branch reset closes an open pull request](../gotchas/branch-reset-closes-pull-request.md).

The correct spelling is one operation with no observable intermediate state:
read the target commit for its tree, create a tree on it, create a commit
with the target as parent, then upsert once to the finished sha. The branch
never rests on the bare target head, so no pull request is ever momentarily
empty. No API changed to fix this: the members needed to compose it
correctly already existed. What was missing was the warning, so both
members' documentation carries it.

## Projections that replace consumer code

- **A commit read returning its tree sha.** Consumers reach for a commit
  purely to get a tree for the Git Data API; the projection drops a whole
  client requirement out of the consumer's function signature.
- **Repository settings as a faithful projection plus narrow accessors.**
  Consumers hit the same endpoint for different subsets — the full settings
  block, the default branch, the node id — so both the full projection and
  narrow accessors exist. All of it lives on `GitHubRepository`, which
  already owns the route.
- **Semver-aware tag selection.** Returning tag strings forces a consumer
  into an effect per parse and per comparison to find its latest release.
  Here parsing and comparison are the sync primitives `@effected/semver`
  already exports, so the whole selection is one pass over the page stream
  with no effect round trips. The tag-name-to-version convention is
  documented and pluggable — the default strips a leading `v` and takes the
  substring after the last `@` — with an override for anything else, and
  prereleases excluded unless asked for.
- **Associated pull requests, named for what they answer.** A method a
  consumer cannot find gets a cast instead, which is a discoverability
  failure as much as a typing one.

## Shapes corrected against the domain rather than against fixtures

- **A file list answers with typed entries, not paths** — path and status,
  plus line counts and any pre-rename path, the same projection the
  commit-diff read returns, because GitHub answers both endpoints with the
  same wire shape.
- **Head and base shas are required fields.** GitHub always reports both.
  Whether a pull request has merged is likewise a fact GitHub always
  reports, so it is a real option rather than an optional key, and the
  projection constructs that option rather than decoding one.
- **A pull request says where its head lives, who opened it and, when the
  endpoint reports it, how many commits it holds.** `PullRequest.Info.headRepo`
  is an option of `PullRequest.HeadRepo` (`owner`, `name`, `fork`): none when
  GitHub answers `head.repo: null`, which it does once a fork is deleted.
  `fork` is the head repository's id differing from the base repository's
  (GraphQL's `isCrossRepository`), not GitHub's `repository.fork`, which is
  true for a pull request opened inside a fork from its own branch and false
  for one from an upstream repository into its fork. `author` is an option of
  the login, none for a deleted account. Both come from every producer at no
  extra request, and both default to none in the constructor, so a test
  double that omits `headRepo` reads as a deleted head repository. `commits`
  is an optional key: present from the single pull request answers (`get`,
  `create`, `update`, `upsert`) and absent from `list`,
  `listAssociatedWithCommit` and `listMergeStates`, whose wire shape has no
  count; nothing is requested to fill it. A pull request answered without a
  base repository fails as a decode error.
- **A commit summary carries its parents**, required — empty for a root
  commit, two or more for a merge — so "which commit did this come from"
  never needs a raw route.
- **A content read keeps all three of its guards**: reject a directory
  listing, reject a non-file type, and reject any encoding other than
  base64, because an over-size file comes back with a different encoding
  and decoding it as base64 yields silent garbage.
- **A sticky-comment marker is a pure class**, not a hardcoded vendor
  string and not a layer parameter, so it carries no branding and is
  testable without a client.
- **Auto-merge is an explicit method**, not an option that fired a mutation
  from a tap after create or update, which is how a failure could surface
  from a call that had already succeeded.
- **A merge method read from GitHub decodes into the kit's spelling.**
  GitHub writes `MERGE`, `SQUASH` and `REBASE` in GraphQL and in a
  merge-queue rule; `MergeMethod.FromGitHub` decodes them into the lowercase
  `MergeMethod` that `setAutoMerge` takes, so `AutoMergeRequest.mergeMethod`
  and `MergeQueueRule.mergeMethod` go straight back into a write.
  `setAutoMerge` encodes through the same codec, so the mapping is written
  once.
- **A poll-to-completion loop has no sentinel error.** The loop tests
  the success value, rather than encoding "not done yet" as an error value.
  `WorkflowDispatch.dispatchAndWait` counts the time its requests and their
  retries take against the timeout, on the clock's monotonic time, and drops a
  check still waiting when it runs out. It then makes one last check, so a run
  that finished after the previous check is still found. That check is one
  request: `SingleAttempt` (`internal/singleAttempt.ts`) makes the transport
  skip its retries, and ten seconds bound it. A rotating App client whose token
  is spent by then mints a new one first, and `makeRotatingClient` takes that
  mint out of the single attempt, since the check has not been sent yet. A mint
  that still fails on the network, a 5xx or a rate limit ends the wait as running
  out does; one GitHub refuses fails as `unauthorized`. Running out fails with
  `RunTimeoutError`, never with a status GitHub did not send. The run is not
  cancelled. An interval or a timeout that
  is not longer than zero is `refused` before the dispatch. When the dispatch
  answers 204 and names no run, the run is looked for in one page of ten of the
  workflow's own runs (`/actions/workflows/{workflow_id}/runs`, filtered by
  event, branch and creation time on GitHub's side), so a busy repository cannot
  hide it. GitHub documents an id or a file name for that route, so a workflow
  given as a path is listed by its last segment.

## Reads that say how a change will land

Three reads exist so a caller can decide how to submit a change before it
pushes, and say "not checked" cleanly when it cannot ask.

- **A branch's effective rules are a typed read, rulesets only.**
  `Ruleset.branchRules(branch, { page })` pages through
  `GET /repos/{owner}/{repo}/rules/branches/{branch}` and decodes each entry
  into one class per rule type: `CreationRule`, `UpdateRule`, `DeletionRule`,
  `RequiredLinearHistoryRule`, `MergeQueueRule`, `RequiredDeploymentsRule`,
  `RequiredSignaturesRule`, `PullRequestRule`, `RequiredStatusChecksRule`
  and `NonFastForwardRule`, each with an `origin` naming its ruleset. A type
  this package does not model decodes to `OtherBranchRule` with its raw
  parameters instead of failing the read, because GitHub's rule vocabulary
  keeps growing. A known type that arrives without `parameters` reads as
  GitHub's own defaults (no approvals, every flag off, no checks); a known
  type whose parameters break GitHub's description fails `kind: "decode"`.
  The route answers active rulesets only. **Branch rules never include
  classic branch protection**, which is a separate API this read does not
  call, and a summary built from them says nothing about it.
- **The summary decides, and names what it counts.**
  `Ruleset.summaryFromRules(rules)` answers `mergeQueue`,
  `signedCommits`, `pullRequest` (an `Option` of the largest approval count),
  `requiredChecks` (de-duplicated, in GitHub's order) and
  `directPushBlocked`. A direct push counts as blocked under `pull_request`,
  `merge_queue`, `required_status_checks`, `required_deployments` and
  `update`, and under no other type: `non_fast_forward`,
  `required_signatures`, `required_linear_history`, `creation` and
  `deletion` constrain a push without refusing every one. The summary speaks
  for an actor without bypass, since the read does not say who can bypass.
- **The repository comes from `Repo`, per call.** `branchRules` takes no
  repository, as no resource method does: a caller holding a
  `GitHubClient` provides `Ruleset.layer` over it once and
  `Repo.provide(Repo.makeRef(owner, repo))` per repository, and the method's
  TSDoc example goes from a client to a `BranchRulesSummary` that way.
  `Repo.makeRef(owner, repo)` is `make({ owner, repo })` positionally; `slug`
  is a derived getter, never a constructor field, so only a plain object
  literal typed as `RepoRef` ever asks for one.
- **A summary caches as JSON through `Schema.toCodecJson`.**
  `BranchRulesSummary.pullRequest` is a `Schema.Option`, whose encoded side
  is the `Option` itself, so a plain `Schema.fromJsonString` writes
  `{"_id":"Option",…}` and refuses to decode it back.
  `Schema.fromJsonString(Schema.toCodecJson(BranchRulesSummary))`
  round-trips. `PullRequest.MergeState` needs nothing: its absent parts are
  `OptionFromNullOr` and its encoded form is GitHub's own answer.
- **"Not checked" is a kind, not a new error.** The rules read and the
  custom-property read fail `GitHubError` like every REST call: a 404 (no
  access, and for custom properties a user-owned repository too) is
  `kind: "notFound"`, a 403 is `kind: "unauthorized"`, and a network failure
  or 5xx is `kind: "transport"`. A caller recovers the first two with
  `GitHubError.hasKind("notFound", "unauthorized")`; the shared classifier
  already draws the line, so no second error class was added.
  `unauthorized` stays one kind for both 401 and 403;
  `GitHubError.isBadCredentials` reads `status` to pick out the 401 (no
  usable token) from the 403 (a valid token without the permission). A
  token that was never configured is caught before any request:
  `GitHubClient.layerFromConfig` fails with core's `ConfigError`.
- **Pull request merge state is a GraphQL read beside the REST `get`.**
  `PullRequest.mergeState(number)` reads `reviewDecision`,
  `autoMergeRequest`, `mergeQueueEntry` and `mergeStateStatus`, fields REST
  does not carry, into `PullRequest.MergeState`, whose literal unions match
  GitHub's enums and whose absent parts are `Option`s.
  `PullRequest.listMergeStates({ head, base, page })` is the paginated REST
  `list` of open pull requests from `head` joined to one `nodes(ids:)` read
  per 100 of them, so a fork's `owner:ref` head works and there is still one
  pagination engine. An unknown enum value fails decode rather than passing
  through.
- **The merge-commit fill is opt-in, and the overloads make the error
  channel honest.** The REST pull request object no longer carries
  `merge_commit_sha`, so `PullRequest.Info.mergeCommitSha` comes from GraphQL
  `mergeCommit.oid`, and only when asked: `get`, `update`, `list` and
  `listAssociatedWithCommit` each take `mergeCommits?: boolean` and are typed
  as an overload pair. Without `mergeCommits: true` (absent, `undefined` or
  `false`) the call makes no GraphQL request and its error channel is
  `GitHubError` alone. With `true`, or a `boolean` not known to be `false`, it
  is `GitHubError | GitHubGraphQLError`. `upsert` and `create` never fill it,
  so `upsert` is `GitHubError` only. A REST answer that does carry the field
  (a client pinned to an older api-version) is used on a merged pull request
  with or without the option. Each member is one `Effect.fn` body behind
  overloaded function declarations, the shape `ToolInstaller.provisionArchive`
  uses, so the span name and the `makeTest` double are unchanged; a test stub
  that fails a no-option call with `GitHubGraphQLError` no longer typechecks.
  `listMergeStates`, `mergeState` and `setAutoMerge` keep `GitHubGraphQLError`:
  their GraphQL read is the operation, not an optional fill.
- **Custom property values keep their three shapes.**
  `GitHubRepository.customProperties` reads
  `GET /repos/{owner}/{repo}/properties/values`, which GitHub does not
  paginate, into `CustomPropertyValue { propertyName, value }`, where
  `value` is a string, a `multi_select` property's string array, or `null`
  when unset, never flattened. `customProperty(name)` is the lookup by exact
  name and returns an `Option`, per
  [lookups return Option](../conventions/lookups-return-option.md).
- **Visibility is read fail-closed.** `GitHubRepository.visibility` decodes
  the repository payload's `visibility` and `private` together, so only an
  answer saying public in both is `"public"`; a 200 it cannot read (a null
  body, a missing field, an unknown value) fails `kind: "decode"` rather
  than guessing, and a missing or unseen repository fails `kind: "notFound"`.
  Not an `Option`: a repository always has a visibility, so a miss is a
  failure, not an absent value.

## The configuration-write half

Secrets, variables, rulesets, deployment environments, security features and
CodeQL default setup write a repository's configuration, repeatedly, across
a fleet — a different kind of surface from the read-and-report services.

- **A read that takes no argument is an effect, not a function**, on every
  service of the package: here `DeploymentEnvironment.list`,
  `RepositoryVariable.list`, `Ruleset.list`, `CodeScanning.languages` and the
  three `RepositorySecurity` reads, and elsewhere `AuthenticatedApp.get`,
  `WorkflowDispatch.list` and the reads of `GitHubRepository`. Each run sends
  its own request in its own span and reads `Repo` afresh, so a scoped
  `Repo.provide` still applies; `packages/github/__test__/readValues.test.ts`
  pins that. A read with an optional argument, such as
  `RepositorySecret.list(scope?)`, stays a function.
- **A repository-scoped write must never be able to reach an organization's
  object.** `GET /repos/{owner}/{repo}/rulesets` returns rulesets inherited
  from the organization alongside the repository's own, indistinguishable
  without `source_type`. `upsert` filters on `source_type` before matching:
  when a listing mixes scopes, the scope discriminant is not an optional
  field of the projection, it is the projection's reason for existing.
- **A role the organization lacks is an answer, not a failure.** GitHub has
  no read of an organization role by name, so `Ruleset.roleId` reads the
  whole list and answers an `Option`, `none` when no role has the name. A 403
  or a 404 for the list stays a `GitHubError`: absence and being unable to ask
  never look alike. `teamId` is a by-slug read, so GitHub's own 404 is its
  failure.
- **A truncated list read is worse than a failed one, because it looks
  complete.** Secrets, variables, rulesets, environments and the workflow
  listing all paginate: a cleanup policy deleting undeclared resources
  seeing a subset, or a ruleset upsert's existence check missing an existing
  ruleset past page one and creating a duplicate instead of updating, are
  both wrong decisions rather than missing data.
- **A normaliser must also accept the form its own parameter type
  declares.** `GitHubRepository.updateSettings` wraps a bare `"enabled"` in
  `security_and_analysis` into the `{ status }` form GitHub requires, and
  drops merge keys whose owning strategy is being disabled — but it must
  also pass the already-typed `{ status: "enabled" }` form through
  untouched, since `RepositoryPatch.RepositoryPatch` is GitHub's own parameter type and a
  normaliser that only recognized the bare form silently discarded that
  block while the request still returned 200.
- **A write reports what it sent, not what it was asked for.**
  `GitHubRepository.applySettings` returns `AppliedSettings` — the REST and
  GraphQL keys that actually went out, in the caller's own names — which
  diverge from the input exactly when preparation drops a field GitHub
  would reject.
- **Secret writes carry the sealed box, and it is not optional.** GitHub's
  secrets API accepts only libsodium sealed-box ciphertext.
  `packages/github/src/internal/crypto.ts` carries the algorithm's own trap:
  both the concatenation order and the 24-byte nonce length are fixed by
  libsodium, and getting either wrong produces a box GitHub accepts and
  cannot decrypt.
- **A workflow listing belongs on the service that already owns the route
  family.** `WorkflowDispatch.list` reports GitHub's state string without
  interpreting it — whether a disabled workflow counts is a server-side
  rule this package cannot test — and a repository with no workflows
  answers with an empty array, so absence stays distinguishable from being
  unable to ask.
- **Cancelling a finished run is not a failure.** `WorkflowDispatch.cancelRun`
  answers `"cancelled"` on GitHub's 202 (the run stops shortly after, not
  necessarily before the call returns) and `"alreadyCompleted"` on the 409
  GitHub sends for a run that already finished, mapped by status alone;
  every other failure stays a `GitHubError`.
- **A refused re-run is checked against the run before it is reported.**
  `WorkflowDispatch.rerun(runId, { fromAttempt? })` answers `"rerun"` on
  GitHub's 201. A 409, a 422 or a 403 that is not a rate limit (the error's
  own `retryable` decides, so no status is classified twice) may be the echo
  of a re-run that landed and lost its reply, since the client's retry or
  the caller's then meets a run that is already running again. So the
  method reads the run once and lets it decide: with `fromAttempt`,
  `"rerun"` exactly when `runAttempt > fromAttempt`; without it, when
  `runAttempt > 1` or the status is not `completed`, a looser rule that
  reports a run re-run earlier and refused now as `"rerun"`. Otherwise
  `"refused"`. Neither rule can tell this call's re-run from one somebody
  else made in between. A rate limit, a 5xx and a transport failure stay
  retryable `GitHubError`s and never read the run, and a failure of the
  read is the method's failure rather than a `"refused"` nobody verified.
  `WorkflowRunStatus` carries `runAttempt` and `triggeringActor` as
  optional keys, absent when the server does not report them, so a caller
  can pass back the attempt it saw.

## The check-run bracket concludes on every exit

A bracket built from a success tap and an error tap fires on success and on
a typed failure only. An interrupted run and a defect both leave the check
run in progress forever, and GitHub never reaps such a run, so it blocks
branch protection until a human deletes it by hand.

The bracket is therefore an exit-aware finalizer, running uninterruptibly,
which is what lets the concluding request survive the very interrupt that
triggered it. The defaults: success on success, failure on a typed failure
or a defect, and cancelled on an interrupt only. Only the success path keeps
the error channel, because failing to record a success is a real failure
the caller should see, whereas on the other paths the completing call is
ignored — neither an interrupt nor an existing failure should be replaced by
whatever went wrong while reporting it.

The create runs on a child fiber, which the bracket joins interruptibly. An
interrupt that arrives after GitHub stored the run and before the callback
starts would otherwise leave it in progress with its id lost, because only the
answer names the id. The interrupted bracket therefore waits `CREATE_GRACE`,
ten seconds on the Effect `Clock`, for that answer and concludes the run as
cancelled when it comes. Past the grace it interrupts the create and lets the
interrupt through, so neither a create that never answers nor a client sleeping
before a retry holds a cancelled program. A run stored but not answered in that
time is left in progress.

The concluding request is uninterruptible. When the exit holds an interrupt, even
beside a failure from a cleanup, it runs on a child fiber for at most
`CONCLUDE_GRACE`, 30 seconds on the `Clock` with the client's retries counted,
and is then stopped: the interrupt goes through and the run is left as it is. So
an interrupt is held for 30 seconds, or 40 when it arrives during the create.
When `use` succeeds or fails the request has no limit, and an interrupt that arrives
while it is under way waits for it.

The callback receives a conclude handle as a second parameter rather than
returning an outcome the bracket maps, so a findings-derived verdict — a
strict-warnings input escalating a neutral conclusion — can be recorded
without entangling the verdict with the callback's own return value, and
without needing a separate mechanism for the failure and interrupt paths
that have no return value at all. The handle stores the verdict in a ref and
the finalizer writes it exactly once, on whichever path the callback leaves
by — the last verdict wins, and the handle's error channel is `never`.

Outside the bracket, the run's surface is additive over the original
`create(name, headSha)`, which still starts an in-progress run:

- `create`'s options queue a run instead (a queued run carries no
  `started_at`) and set `external_id`, `details_url` and the initial
  `output`; an empty external id is not sent, because no lookup can match it.
  The output goes through the same encoder and byte cap as `update`'s, so a
  queued run with a title and summary is one request: a create followed by an
  update was two, and losing the second left a titleless run on the PR.
- `update(id, output?, options?)` takes the output as optional: omitted, no
  `output` key is sent and the run keeps the output it has, so a queued run
  moves to in progress with only `status` and `details_url`. Its options move
  the status between queued and in progress and set `details_url`;
  completing stays on `complete`, which records the conclusion. `update(id)`
  with neither still sends one PATCH carrying only the coordinates: every
  call is exactly one request, never a silent skip.
- `complete(id, conclusion, output?, options?)` takes a `detailsUrl` option,
  sent as `details_url` only when given, so a finished run can link to the
  workflow run behind it without losing the `completed_at` stamp or the
  output byte cap.
- Every write (`create`, `update`, `updateIfOpen`, `complete`) takes `actions`, the run's buttons, and `conclude` passes them
  through `withCheckRun` in `complete`'s options. `CheckRun.Action` measures
  GitHub's length limits (label 20, description 40, identifier 20), and
  `CheckRun.Actions` is a union of tuples of zero to three, so a fourth button
  is a compile error or a decode failure, never dropped as an over-long
  annotation list is. An omitted option sends no `actions` key and an empty
  list is sent as given. The webhook a click sends is the App's to receive.
- Every member that answers a run (`create`, `get`, `update`, `complete`,
  `findByExternalId`, `findAllByExternalId`, `updateIfOpen`)
  **decodes** the response into `CheckRunRef` rather than constructing it, so
  a response missing a field fails with a typed `decode` error naming the
  operation instead of dying.
- `findByExternalId(headSha, name, externalId)` lists every run of the
  commit filtered by name — `filter: "all"`, since GitHub's default returns
  only the newest run per name and would hide an older match — paginates,
  matches `external_id` locally and answers the newest by id. An empty
  external id is none without a request.
- `findAllByExternalId(headSha, externalIds)` answers a map from external id
  to the newest run carrying it, over **one** paged listing with
  `filter: "all"` and no name filter, so a plan of several checks costs one
  walk instead of one per check. It shares `findByExternalId`'s two rules —
  which ids can match (never `""`) and newest-is-highest-id — through one
  pair of helpers, so the members cannot drift; an id no run carries has no
  entry, and no matchable id means no request.
- **A status sent to a completed run is ignored, but its output is not.**
  GitHub's documentation does not say what happens. A probe found that
  `"queued"` or `"in_progress"` sent to a completed run answers 200 and
  leaves it completed, but an output in the same PATCH overwrites the final
  report and a conclusion overwrites the verdict
  ([the probe](../measurements/check-run-update-on-completed-run.md)).
  `update` sends the PATCH as asked. `updateIfOpen` is the
  guarded form, which protects a finished run's report from a late write:
  it reads the run, skips the PATCH when the run is `completed`, and
  answers `{ updated, run }`, either the PATCH's run or the completed run it
  read. A read then a write is two requests and GitHub offers no
  conditional check-run update, so the guard narrows the race with a
  concurrent completion but cannot close it. When the completion lands in
  that gap, GitHub can apply the status and leave the run open with its
  conclusion still set; `CheckRunRef.reopened` tests an answer for that
  shape, and the caller completes the run again from the verdict it holds. It is a separate member, not
  an option on `update`. A return type that changed with an option would
  break every double that stubs `update` with a plain effect.
  Its read retries a 404 as the PATCH routes do.
- Times (`started_at`, `completed_at`) come from `Clock`, so `TestClock`
  drives them.
- `CheckRunRef` carries the whole read model, every addition an optional
  key so a double built from the original four fields stays valid: head
  sha, node id, the status and conclusion as literal sets, start and
  completion times, the check-suite id, and the output's title, summary and
  annotation count — never the long-form text. `url` keeps meaning the
  web URL, `""` when GitHub sent none; `htmlUrl` is the same field with
  its `null` kept and `apiUrl` is the REST URL, so the two are never
  confused under one name.
- The reported conclusion set is the write set plus `stale`. GitHub's
  check-run response schema omits it, but its update endpoint documents
  that only GitHub can set it, so a read refusing it would fail on any
  commit with an abandoned run. A status or conclusion outside the sets is
  a typed decode failure, not an unknown string.
- `update` and `complete` answer the PATCH response decoded. A response
  that cannot be read fails `decode` after the write has landed, and their
  TSDoc says so, since a caller that sends the write again would repeat it.
  The bracket's finalizer sends the completing PATCH through a private
  `settle`, which discards the response: a run GitHub already concluded
  must not fail the program over a field nobody asked to read. `settle`
  and `complete` share one request builder and one span name, so neither
  the wire bodies nor the traces can drift.
- `list(ref, options?)` reads the runs on a commit, filtered by name, app
  and status on GitHub's side, every page unless bounded. Its `filter`
  defaults to GitHub's own `latest`, unlike `findByExternalId`, which
  needs `all`.

## The app-level surface needs no repository

`AuthenticatedApp` is the one resource without a repo coordinate: the
app's own record, its webhook delivery log, redelivery and uninstalling
are app-level routes, authenticated with an App JWT from the App client
layer. Its module imports no signer — the credential is the client's —
so it stays outside the reachability edge the App module owns.

The delivery log is a lazy stream: GitHub pages it by cursor, the walk
follows the `Link` header, and a sweep that stops at the edge of its time
window fetches no further page. Delivery, installation and repository ids
are int64 on GitHub's side; each is decoded as a safe integer, so an id
past 2^53, already rounded by `JSON.parse`, fails the read rather than
naming a different delivery.

## Byte budgeting is a pure method

GitHub caps a check-run summary at a byte count, not a character count, and
rejects the request when it is exceeded. Emoji and box-drawing characters
cost several bytes each, so a character-count check passes while the
request fails. That logic lives as a pure method on the output value class,
testable with no client at all. Stripping one trailing replacement
character after slicing the byte buffer is not enough — a split four-byte
code point can produce more than one — so the trim runs until the tail is
clean; a property test asserts the result is valid UTF-8 within budget for
arbitrary input. The arithmetic runs on `TextEncoder`/`TextDecoder`, never
the Node `Buffer` global, so it runs on a Worker without `nodejs_compat`; a
structural test fails on any `Buffer` named under `src/`, and file contents
decode through core `Base64` for the same reason.

## The permission comparator is not a service

It is a pure ordinal comparator over a record the caller already holds,
with zero octokit and zero requirements: a pure class with a comparison
method and two assertion effects. Wrapped in a service, a comparator would
need a whole-behaviour test double reimplementing the entire ranking; as a
pure class it needs none. There is no "warn on over-permission" member: the
comparison returns the extras and the caller decides what to log.

## Attestation and artifact metadata

Attestation upload and listing are the REST half of a three-way split —
signing and SBOM assembly are `@effected/sbom`'s, and the mint-sign-build-attest
pipeline is consumer composition. Two behaviours are deliberate: an owned schema rather
than a generated response type, because the generated types describe another API
version than the one the client sends, and two distinct statuses both meaning "no
attestations", degraded to an empty list. The listing walks every page, and those
two statuses mean none only before an entry has been read: after one, they fail
the call like any other failure, so a listing is complete or a failure. A 409
fails on every page: the listing passes `firstPageConflict: "fail"`. A
listed entry with neither a `bundle_url` nor an `id` fails `kind: "decode"`
rather than being left out: a verifier that silently sees fewer attestations
than exist is the unsafe direction. An
attestation's web address is built by `webBaseUrlFor`
(`src/internal/uploads.ts`) from the base URL the client was configured with,
never from a fixed github.com, and an upload GitHub answers without an id fails
the decode.

Artifact metadata's endpoint is org-scoped rather than repository-scoped,
and the organization is nonetheless resolved from the repo coordinate's
owner like every other resource, rather than taken as a positional
argument — the scoped override covers the cross-org case exactly as it
covers the cross-repository one.

## One internal projection stays internal

The raw wire shape a file list decodes from is exported from its own
module — shared between the two endpoints that answer with it — but
deliberately not from the entry point, because it is octokit's vocabulary
rather than this package's. The typed entry is the public type; the raw
shape is how it gets built.
