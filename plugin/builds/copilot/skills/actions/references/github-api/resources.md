# Resource service catalogue

Load when: you need a specific `@effected/github` resource service's member
list, signature, or return type. Routing, error, pagination and layer
patterns live in `SKILL.md` — this file is the per-resource lookup only.

Every service below is a module of the same name holding one shape: the class
`<Name>.<Name>` (`Context.Service<Self, Shape>()("@effected/github/<Name>")`),
`<Name>.layer: Layer.Layer<<Name>.<Name>, never, GitHubClient.GitHubClient>` built as
`Layer.effect(<Name>, Effect.map(GitHubClient, (client) => make(client)))`, plus
`makeTest(overrides?: Partial<Shape>)` and `layerTest(overrides?)` where every
unstubbed member dies **when run**, naming itself — calling it only builds the
effect, so the defect is in its `Exit` (assert there, not with `assert.throws`);
a value member such as `GitHubRepository.settings` is the dying effect itself
and reads `was read but not stubbed`. A type named without a prefix in a section is exported by that section's module. `E` is `GitHubError.GitHubError` unless noted. Every
method requires `Repo` in its `R` unless noted (`ArtifactMetadata` is
org-scoped and does not). Signatures below are abridged to shape — grep the
installed package for exact parameter names.

## `GitBranch`

Branch refs in GitHub's Git Database API — not local git; no subprocess, no
working tree (`@effected/git` is the package that runs git).

| Member | Signature | Notes |
| --- | --- | --- |
| `create` | `(name, sha) => Effect<void>` | Fails `alreadyExists` if already there |
| `upsert` | `(name, sha) => Effect<Outcome>` | `"created" \| "reset"`; one call, no TOCTOU. A reset is observable: `upsert(branch, targetHead)` intending to add a commit later leaves the branch equal to the target, and GitHub auto-closes an open PR whose diff is empty — build the commit first and upsert once, straight to the finished sha |
| `exists` | `(name) => Effect<boolean>` | 404 degrades to `false` |
| `sha` | `(name) => Effect<string>` | Fails `notFound` if absent |
| `shaOption` | `(name) => Effect<Option<string>>` | Absence as `Option.none` |
| `reset` | `(name, sha) => Effect<void>` | Force-moves; fails `notFound` |
| `delete` | `(name) => Effect<void>` | |
| `createLinked` | `({issueNodeId, repositoryNodeId, name, sha}) => Effect<void, GraphQL.GitHubGraphQLError>` | The one operation with no REST equivalent — GraphQL `createLinkedBranch` only |

`main`/`refs/heads/main`/`heads/main` all normalize to the short form. An
empty branch name (after normalizing) fails typed rather than reaching the
API.

## `GitTag`

Tag refs, same Git Database API family as `GitBranch`.

| Member | Signature | Notes |
| --- | --- | --- |
| `create` | `(tag, sha) => Effect<void>` | |
| `upsert` | `(tag, sha) => Effect<void>` | Same `alreadyExists` recovery as `GitBranch.upsert` |
| `delete` | `(tag) => Effect<void>` | |
| `list` | `(options?: {prefix?, page?}) => Effect<ReadonlyArray<TagRef>>` | `TagRef = {tag, sha}`. `prefix` filters client-side — GitHub has no server-side ref-prefix filter here |
| `resolve` | `(tag) => Effect<string>` | Dereferences annotated tags; fails past a peel depth of 5 |
| `latestSemver` | `(options?: LatestSemverOptions) => Effect<Option<SemverTag>>` | `SemverTag = {tag, sha, version}`. One pass over the page stream, both parse and compare synchronous via `@effected/semver` — no per-candidate `Effect` round trip. **Picks the highest parsed version, not the most recently created tag** — in a monorepo with independently-versioned packages the two can disagree; scope with `prefix` to the package you mean |

`LatestSemverOptions`: `prefix?`, `includePrerelease?` (default excludes
prereleases), `extract?: VersionFromTag` (override the tag→version
convention), `page?: PageOptions.PageOptions`. The default `versionFromTag` strips a
leading `v` and takes the substring after the last `@`, covering `v1.2.3`,
`pkg@v1.2.3` and `@scope/pkg@1.2.3`.

## `GitCommit`

Commits, trees and blobs in the Git Database API.

| Member | Signature | Notes |
| --- | --- | --- |
| `get` | `(sha) => Effect<CommitRef>` | `CommitRef = {sha, treeSha, parents}` — built so no caller casts for `tree.sha` as a `base_tree` |
| `readTree` | `(tree, {recursive?}?) => Effect<ReadonlyArray<TreeEntry>, GitHubError.GitHubError \| TreeTruncatedError>` | `tree` is a tree's sha, or a commit's sha, branch or tag. `TreeEntry = {path, mode, type, sha, size?}`. Every level unless `recursive: false`. A tree GitHub cut off is a failure, never a short list |
| `createTree` | `({changes, baseTree?}) => Effect<string>` (tree sha) | `changes: ReadonlyArray<FileChange>` — a `FileContent \| FileDeletion` tagged union |
| `createCommit` | `({message, tree, parents}) => Effect<CreatedCommit>` | `CreatedCommit = {sha, htmlUrl}`; `htmlUrl` is the creation reply's `html_url`, so it is right on GitHub Enterprise Server too. A reply with no `html_url` fails `kind: "decode"` after the commit was created (the message names its sha): do not create it again |
| `commitFiles` | `({branch, message, changes}) => Effect<CreatedCommit>` | Read branch → build tree on its commit's tree → create commit → move ref, as one operation; a reply with no `html_url` fails as on `createCommit`, after the branch has moved; the ref move is not forced — a branch that moved underneath you is a real conflict. **"Commit onto a branch you own", not a rebase**: never spell a rebase as `GitBranch.upsert(branch, targetHead)` then `commitFiles` — between the calls the branch *is* the target head and GitHub auto-closes an open PR with an empty diff; compose `get` → `createTree` → `createCommit` (target as parent) → one `upsert` to the finished sha |

## `GitHubCommit`

Reading commits as GitHub reports them — not the Git Database API. Pick by
what you're doing: writing a commit onto a tree is `GitCommit`; reading what
a commit says is `GitHubCommit`.

| Member | Signature | Notes |
| --- | --- | --- |
| `get` | `(ref) => Effect<CommitSummary>` | `{sha, message, author, authorLogin?, url, parents}`; `.subject` getter is the message's first line; `parents` is empty for a root commit, two or more for a merge |
| `list` | `(options?: {ref?, path?, page?}) => Effect<ReadonlyArray<CommitSummary>>` | |
| `compare` | `(base, head) => Effect<CommitComparison>` | `{status, aheadBy, behindBy, commits, files}`; paginates by commit |
| `changedFiles` | `(ref, options?: {page?}) => Effect<ReadonlyArray<CommitFile>>` | Paginates by file, 300/page — GitHub's own constraint, so a one-commit `compare` is permanently truncated at 300 files no matter what you pass |

`CommitFile = {path, status, additions, deletions, previousPath?}`; `status`
is one of `added/removed/modified/renamed/copied/changed/unchanged`. A status outside
that list fails `kind: "decode"`, from `compare`, `changedFiles` and
`PullRequest.listFiles` alike, and so does a comparison `status` other than
`diverged`, `ahead`, `behind` or `identical`.

## `GitHubRepository`

| Member | Signature | Notes |
| --- | --- | --- |
| `settings` | `Effect<Settings>` | The faithful generated payload, not a hand-picked projection — deliberately, so a caller needing sixteen fields never re-declares them |
| `updateSettings` | `(patch: RepositoryPatch.RepositoryPatch) => Effect<Settings>` | Build the patch with `RepositoryPatch.makeUnsafe(draft)` — see below |
| `defaultBranch` | `Effect<string>` | Derived from `settings` |
| `nodeId` | `Effect<string>` | The repo's GraphQL node id, needed by `createLinkedBranch`/`createPullRequest`-family mutations |
| `topics` | `Effect<ReadonlyArray<string>>` | One `GET`, no pagination — the response carries the whole set |
| `setTopics` | `(names) => Effect<ReadonlyArray<string>>` | `PUT` replaces the whole set; `[]` clears it. Returns what GitHub **stored**, which is lowercased — record that, never `names`, or the next read looks like drift |

`settings`, `defaultBranch`, `nodeId` and `topics` are properties, not functions.

**Never cast into `RepositoryPatch.RepositoryPatch`.** Octokit's generated params spell an
optional field as `has_issues?: boolean`, *not* `boolean | undefined`, so
under `exactOptionalPropertyTypes` (on in the silk tsconfig base) the
`Partial`-shaped value you actually have — "apply only what the user
configured" — does not assign to it at all. `RepositoryPatch.makeUnsafe`
is the supported bridge: it takes a `RepositoryPatch.Draft` (every field may
be an explicit `undefined`) and drops the undefined keys, which is also what
the wire needs — `PATCH` reads an absent field as "leave it alone", while an
explicit `null` is a value.

```ts
import { RepositoryPatch } from "@effected/github";

const patch = RepositoryPatch.makeUnsafe({ has_issues: config.has_issues, description: config.description });
```

Build the draft as an object literal. A key-by-key loop (`draft[key] =
source[key]` over a union `key`) still defeats TypeScript's correlation
between two indexed accesses, which no helper can fix.

**A settings map is a body, never request options.** The client reads `baseUrl`,
`url`, `headers`, `request`, `mediaType`, `method` and `data` off a call's flat
parameters as the request itself, and the route's `owner` / `repo` as its path,
so an open map spread into them can send the authenticated PATCH to another
host with the token attached. `updateSettings` and `applySettings` send the
settings as the `data` body, where no key is read as an option;
`RepositoryPatch.makeUnsafe` throws a `RepositoryPatch.RepositoryPatchError` for any of those
names (and `__proto__`) in the draft or `extra`, `RepositoryPatch.makeResult`
answers it as a failure, for keys that come from data, and `applySettings` reports them in
`ignored`, even under `unknownKeys: "send"`. Do not hand-roll the same write
with `client.request("PATCH /repos/{owner}/{repo}", { ...settings, owner, repo })`.

The same holds for every open map the package sends.
`DeploymentEnvironment.upsert(name, config)` sends `config` as the `PUT`'s
`data` body, and a config naming a request option, `owner`, `repo`,
`environment_name` or `__proto__` dies with a `RangeError` before any
request. `client.graphql` sends its variables inside a
`{ query, variables }` body, so a variable named `baseUrl` or `headers` stays
a variable (octokit's own `graphql` method reads those names as request
options). `client.request` is the raw surface: its `Rest.RequestExtras`
(`headers`, `mediaType`) are real options, so never spread an untrusted map
into its params; pass it as `data` when the route has a body. An option that
would move the request (`baseUrl`, `url`, `request`, `method`) is refused
there with a `refused` `GitHubError.GitHubError` and nothing sent.

## `GitHubContent`

| Member | Signature | Notes |
| --- | --- | --- |
| `getFile` | `(path, options?: {ref?}) => Effect<string>` | Fails `kind: "refused"` on a directory listing, a non-`file` type, and any encoding other than `base64` — an over-size file comes back `encoding: "none"` and would decode to silent garbage |
| `getFileOption` | `(path, options?) => Effect<Option<string>>` | Absence (404) as `Option.none` — "the file isn't there" is not an error for a config read |

## `GitHubIssue`

| Member | Signature | Notes |
| --- | --- | --- |
| `get` | `(number) => Effect<Info>` | |
| `list` | `(options?: {state?, labels?, page?}) => Effect<ReadonlyArray<Info>>` | |
| `close` | `(number, reason?: "completed"\|"not_planned") => Effect<void>` | |
| `label` | `(name) => Effect<Option<Label>>` | `Label = {name, color, description}`; `none` when the repository has no such label, or the token cannot see the repository; an empty name, `.` or `..` fails `kind: "refused"` |
| `comment` | `(number, body) => Effect<number>` (comment id) | |
| `linkedIssues` | `(prNumber) => Effect<ReadonlyArray<Linked>, GraphQL.GitHubGraphQLError>` | Owned GraphQL document; `Linked.userLinked` tells you whether a human linked it vs GitHub inferring it. Answers every linked issue, past the first page, and leaves out one GitHub answers as `null` |
| `isCrossReferencedBy` | `(issueNumber, prNumber) => Effect<boolean, GraphQL.GitHubGraphQLError>` | Idempotence guard over the issue timeline so a re-run doesn't comment twice. Reads the timeline page by page until it finds the reference. A pull request of the same number in another repository is not a match, and an entry GitHub answers as `null` is passed over |

`Info = {number, title, state, labels, url, nodeId}` — `labels`
normalizes GitHub's `string | {name}` union to plain names.

## `GitHubRelease`

| Member | Signature | Notes |
| --- | --- | --- |
| `create` | `(input) => Effect<Info>` | |
| `getByTag` | `(tag) => Effect<Info>` | |
| `getByTagOption` | `(tag) => Effect<Option<Info>>` | |
| `list` | `(options?: {page?}) => Effect<ReadonlyArray<Info>>` | |
| `update` | `(id, patch) => Effect<Info>` | |
| `uploadAsset` | `(release, asset: {name, data, contentType, label?}) => Effect<Asset>` | Sends to the upload host derived from the client's configured base (`uploads.github.com`, or `<ghes>/api/uploads`), never the release's `uploadUrl`, which must agree or the upload fails `kind: "refused"`; this holds for `GitHubApp.layerClient`/`layerAppClient` clients too, and after a token rotation. A test double answers through its own `requestDecoded`. Release-asset upload isn't in the generated route map, so the template carries the query itself: `assets{?name}` (`{?name,label}` when `label` is set) — a `name` passed only as a parameter gets silently dropped by octokit and GitHub answers 400. `label` is the release page's display label |
| `listAssets` | `(id, options?: {page?}) => Effect<ReadonlyArray<Asset>>` | Forwards `PageOptions.PageOptions` |

`Info = {id, tag, name, body, draft, prerelease, url, uploadUrl}`;
GitHub's `null` name/body become `""`. `Asset = {id, name, url, size}`.

## `PullRequest`

| Member | Signature | Notes |
| --- | --- | --- |
| `get` | `(number, options?: {mergeCommits?}) => Effect<Info>` | `mergeCommitSha` is absent unless `mergeCommits: true`; only then can it fail with `GraphQL.GitHubGraphQLError` |
| `list` | `(options?: {head?, base?, state?, page?, mergeCommits?}) => Effect<ReadonlyArray<Info>>` | `head` wants `owner:ref` for a cross-fork search; the accessor qualifies a bare ref with your own repo's owner, so pass a fully-qualified `fork-owner:branch` explicitly whenever the head lives in a fork. `mergeCommitSha` is absent unless `mergeCommits: true` |
| `listFiles` | `(number, options?: {page?}) => Effect<ReadonlyArray<GitHubCommit.CommitFile>>` | Full `GitHubCommit.CommitFile`s — path and status, line counts, pre-rename path; the same diff-entry projection `GitHubCommit.changedFiles` returns |
| `listAssociatedWithCommit` | `(sha, options?: {page?, mergeCommits?}) => Effect<ReadonlyArray<Info>>` | Paginates; `mergeCommitSha` is absent unless `mergeCommits: true` |
| `create` | `(input) => Effect<Info>` | |
| `update` | `(number, patch, options?: {mergeCommits?}) => Effect<Info>` | `mergeCommitSha` as on `get`. Conditional spreads, not `...patch` — `exactOptionalPropertyTypes` makes a present-but-`undefined` key different from an absent one |
| `upsert` | `(input) => Effect<Upserted>` | `{pullRequest, created}`; finds the open PR for `head`→`base` via a one-page lookup, else creates |
| `merge` | `(number, options?: {method?, commitTitle?, commitMessage?}) => Effect<string>` (merge sha) | |
| `addLabels` | `(number, labels) => Effect<void>` | |
| `requestReviewers` | `(number, {users?, teams?}) => Effect<void>` | |
| `setAutoMerge` | `(pullRequest, method: "merge"\|"squash"\|"rebase"\|"off") => Effect<void, GraphQL.GitHubGraphQLError>` | An explicit call, never an option on `create`/`update` — firing it from a `tap` after create would let a working create surface an auto-merge failure as if the create itself had failed |

`Info`: `number`, `nodeId`, `url`, `title`, `state`, `head`,
`headSha`, `base`, `baseSha` (branch names and the shas they pointed at),
`draft`, `merged`, `mergedAt: Option<DateTime.Utc>` (an `Option`, not an
optional field — whether a PR has merged is a fact GitHub always reports),
`body?`, `mergeCommitSha?` — read from GraphQL `mergeCommit.oid` (the REST
object no longer carries it), so it is absent until the pull request merges.
`get`, `update`, `list` and `listAssociatedWithCommit` read it only with
`mergeCommits: true` (one GraphQL call for a merged single read, one per 100
merged pull requests for a list), and `upsert` never does. Each is an
overload pair: without the option the error channel is `GitHubError.GitHubError` alone;
with it, a failed read fails the call with `GraphQL.GitHubGraphQLError` rather than
dropping the field.

## `PullRequestComment`

Sticky comments on a pull request or issue, marked with `PullRequestComment.CommentMarker` (a
pure class — see `SKILL.md`).

| Member | Signature | Notes |
| --- | --- | --- |
| `create` | `(issueNumber, body) => Effect<CommentRecord>` | |
| `upsert` | `(issueNumber, marker, body) => Effect<CommentRecord>` | Appends the marker's `.html` to `body`; updates if found, else creates |
| `find` | `(issueNumber, marker, options?: {page?}) => Effect<Option<CommentRecord>>` | Paginates every page of issue comments — a single-page lookup lets a marker silently vanish past the first hundred comments on a busy PR |
| `delete` | `(commentId) => Effect<void>` | |

`CommentRecord = {id, body, url}`.

## `CheckRun`

Uses `CheckRun.Output` (pure class — see `SKILL.md`) for the rendered body.

| Member | Signature | Notes |
| --- | --- | --- |
| `create` | `(name, headSha, options?) => Effect<CheckRunRef>` | Starts `in_progress`, unless `options.status` queues it; `options` also sets `externalId` / `detailsUrl` / `output` / `actions` |
| `get` | `(id) => Effect<CheckRunRef>` | |
| `update` | `(id, output?, options?) => Effect<CheckRunRef>` | Answers the run as GitHub reports it after the PATCH; an answer that cannot be read fails `kind: "decode"` after the write landed, so catch that kind where the write is all you need and do not send it again. Output is truncated to GitHub's byte budget before the request goes out; omitted, no `output` key is sent, so `options` alone moves `status` / `detailsUrl` / `actions` |
| `complete` | `(id, conclusion, output?, options?) => Effect<CheckRunRef>` | Answers the finished run, with the same `"decode"` case as `update`. Stamps `completed_at` from `Clock`; `options.detailsUrl` links the finished run, `options.actions` gives it up to three buttons |
| `withCheckRun` | `<A,E,R>(name, headSha, use: (id, conclude) => Effect<A,E,R>) => Effect<A, E\|GitHubError.GitHubError, R\|Repo.Repo>` | Bracket: concludes `success` on success, `failure` on a typed failure or defect, `cancelled` on an interrupt; a verdict recorded through `conclude` wins on every path. It does not read the answer to its conclusion, so it never fails on one. An interrupt while the run is being created waits up to ten seconds for its id, so that the run can be concluded; after an interrupt the concluding request has 30 seconds. `use` keeps its own `R` and its own `A` |

`CheckRunRef = {id, name, url, status, externalId?}`, decoded from the
response: a response missing a field fails with a `decode` `GitHubError.GitHubError`. For the full bracket contract
(reachable conclusions, the exit-aware finalizer, output truncation
mechanics) see [action reporting](../reporting.md)'s reference.

## `WorkflowDispatch`

| Member | Signature | Notes |
| --- | --- | --- |
| `dispatch` | `(workflow, ref, inputs?) => Effect<void>` | GitHub answers 204, no run id; use `dispatchWithRun` when the id is needed |
| `dispatchWithRun` | `(workflow, ref, inputs?) => Effect<Option<DispatchedRun>>` | Under the pinned api-version every dispatch answers 200 with the run, which is `Some({runId, runUrl, htmlUrl})`; a 204 (an older api-version) is `None`, not a failure; a client pinned before `2026-03-10` sends `return_run_details: true`, which that version removed; a 200 that does not decode fails `kind: "decode"`. Stub the 204 under `GitHubFixtures.layer` with `null` |
| `runStatus` | `(runId) => Effect<WorkflowRunStatus>` | |
| `cancelRun` | `(runId) => Effect<"cancelled" \| "alreadyCompleted">` | 202 is `"cancelled"`; GitHub's 409 for a finished run is `"alreadyCompleted"`, not a failure |
| `rerun` | `(runId, options?: {fromAttempt?}) => Effect<"rerun" \| "refused">` | Re-runs every job as a new attempt under the same run id. 201 is `"rerun"`. On a 409, a 422 or a 403 that is not a rate limit it reads the run once, because a refusal can be the echo of a re-run whose reply was lost: with `fromAttempt`, `"rerun"` when `runAttempt > fromAttempt`; without it, when `runAttempt > 1` or the status is not `completed` (this looser rule reports a run re-run earlier and refused now as `"rerun"`); otherwise `"refused"`. Pass the `runAttempt` you last read. A rate limit, a 5xx or a transport failure fails retryably and is never `"refused"`; a failed read of the run fails the call |
| `list` | `Effect<ReadonlyArray<WorkflowInfo>>` | The repository's workflows, each `{id, name, path, state}`; a repository with none answers an empty array, not a failure |
| `dispatchAndWait` | `(workflow, ref, options?: {inputs?, poll?: PollOptions}) => Effect<WorkflowRunStatus, GitHubError.GitHubError \| RunTimeoutError>` | Dispatches with run details and polls exactly the reported run; only on a 204 does it fall back to finding the run among the workflow's own `workflow_dispatch` runs, by branch and creation time (the workflow given as a numeric id or a whole file name), where concurrent dispatches of one workflow on one ref can be confused; `PollOptions = {interval? = 10s, timeout? = 5m}`. "Not done yet" is a success value, not a sentinel error. `timeout` counts from the dispatch's answer, requests and retries included; when it runs out, one last check is made (a single request, ten seconds at most, a new App token's mint and its retries included), and a run it does not find finished fails `RunTimeoutError {workflow, ref, timeout}`; the run itself is not cancelled. An `interval` or a `timeout` of zero fails `kind: "refused"` with nothing dispatched |

`WorkflowRunStatus = {id, status, conclusion?, url, runAttempt?, triggeringActor?}`,
`.isDone` true once `status === "completed"`. `runAttempt` is 1 on the first
attempt and one more for each re-run; `triggeringActor` is the login of the
user who started that attempt. Both are absent when the server does not
report them.

## `Attestation`

REST upload/list only — signing and SBOM assembly belong to `@effected/sbom`
and the consumer's pipeline respectively (see [supply-chain attestation](../supply-chain-attestation.md), out
of scope for this page).

| Member | Signature | Notes |
| --- | --- | --- |
| `upload` | `(bundle: unknown) => Effect<AttestationRecord>` | `{ id, url }`, the `url` on the GitHub the client's `baseUrl` names; an answer with no id fails `kind: "decode"`. |
| `listForSubject` | `(sha256, options?: {predicateType?}) => Effect<ReadonlyArray<ListEntry>>` | Reads every page; a page that fails, fails the call. 404 and 422 on the first both mean "none", degraded to an empty list rather than an error; a 409 fails; a listed entry with no `bundle_url` and no `id` fails `kind: "decode"` |

`sha256` is normalized to `sha256:<hex>` if the caller didn't prefix it.

## `ArtifactMetadata`

The endpoint is org-scoped, but the organization is resolved from `Repo`'s
`owner` per call like every other resource — `Repo.provide` covers the
cross-org case.

| Member | Signature | Notes |
| --- | --- | --- |
| `createStorageRecord` | `(input: StorageRecordInput) => Effect<ReadonlyArray<number>, GitHubError.GitHubError, Repo.Repo>` | Returns the stored ids. `StorageRecordInput` has no `version` field — the endpoint has no notion of one; sending one is silently accepted by an untyped body and rejected outright by the generated types |

## `TokenPermissions` (pure class, no layer)

| Member | Signature | Notes |
| --- | --- | --- |
| `TokenPermissions.fromGitHub` | `(permissions: Record<string,string>) => TokenPermissions` | A function of the module; ignores any level it doesn't recognize |
| `compare` | `(required) => PermissionResult` | Pure and total. `PermissionResult = {missing, extra}` with `.satisfied`/`.exact` getters |
| `assertSufficient` | `(required) => Effect<void, TokenPermissionError>` | Fails `kind: "insufficient"` |
| `assertExact` | `(required) => Effect<void, TokenPermissionError>` | Also fails `kind: "excess"` if the token holds more than asked |

`read < write < admin`. Not a service — see `SKILL.md`'s pure-classes
section for why.
