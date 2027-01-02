# `@effected/github`: calling GitHub from Effect v4

Typed GitHub REST and GraphQL over the package's own transport and your
application's `HttpClient`, keyed by `@octokit/types`' route map (types only), plus
the resource services (`GitBranch`, `PullRequest`, `GitHubIssue`, …) that
turn raw endpoints into domain operations. General Effect v4 rules — service
shapes, layer composition, memoization, `Schema.Class`, testing idioms —
live in [services and layers](../../effect/references/services-layers.md), [Schema](../../effect/references/schema.md), [idioms](../../effect/references/idioms.md),
[effect-testing](../../effect-testing/SKILL.md); this page states only what `@effected/github` does
differently or as a worked instance.

## What you have

Each name below is a namespace of `@effected/github`, and a service is the class of the
same name inside it: `yield* GitHubClient.GitHubClient`, `GitHubClient.layerFromToken`.

| Construct | Import | Reach for it when |
| --- | --- | --- |
| `GitHubClient` (`.request`, `.requestDecoded`, `.paginate`, `.paginateStream`, `.graphql`, `.rateLimit`) | `import { GitHubClient } from "@effected/github"` | Calling any REST or GraphQL endpoint directly |
| `Repo` | `@effected/github` | Scoping a program to an `owner`/`repo` pair, or targeting a second repo mid-program |
| `RetryPolicy` | `@effected/github` | Configuring the client's one retry/backoff policy |
| `GitHubError`, `GraphQL.GitHubGraphQLError` | `@effected/github` | Classifying or catching a REST/GraphQL failure |
| `GraphQL.makeDocument` | `@effected/github` | Building a typed GraphQL query or mutation |
| `GitBranch`, `GitTag`, `GitCommit` | `@effected/github` | Writing branches, tags, commits and trees through the Git Database API |
| `GitHubCommit` | `@effected/github` | Reading commits as GitHub reports them (not the Git Database API) |
| `GitHubRepository`, `GitHubContent` | `@effected/github` | Repo settings/default branch, or reading a file at a ref |
| `GitHubIssue`, `PullRequest`, `PullRequestComment` | `@effected/github` | Issues, PRs, and sticky PR/issue comments |
| `CheckRun`, `WorkflowDispatch` | `@effected/github` | Check runs, and dispatching/polling another workflow |
| `WorkflowArtifact` | `@effected/github` | Downloading another run's artifact by id, bounded, with a GitHub token. Inside the run, use `Artifact` from `@effected/github-actions` |
| `Attestation`, `ArtifactMetadata` | `@effected/github` | Uploading a signed attestation; artifact storage-record bookkeeping |
| `TokenPermissions`, `CheckRun.Output`, `PullRequestComment.CommentMarker`, `BotIdentity`, `Repo.RepoRef` | `@effected/github` | Pure classes — no layer, no service, testable standalone |

Full per-resource member signatures live in
[`references/resources.md`](github-api/resources.md) — this table is the
routing index, not the catalogue.

## Standards

- **Route through the literal.** `client.request(route, params)` types both
  `params` and the returned data from the route string alone — never invent
  an `operation: string` wrapper, a callback, or a cast; a cast in
  route-typed code is a defect, not a shortcut.
- **Let the route decide what's paginatable, at compile time.** `Rest.Route`
  covers every documented route; `Rest.PaginatingRoute` is the narrower set
  `client.paginate` actually accepts, so a non-paginating route handed to it
  is rejected before the request is ever built. Before you type a helper over
  routes, params or response data, load
  [`references/pagination-retry-errors.md`](github-api/pagination-retry-errors.md):
  it has the full type-level surface (`Rest.Params`, `Rest.Data`, `Rest.RequestExtras`).
- **`requestDecoded` is an escape hatch from the route table, never from
  typing.** Reach for it only when a route is absent from GitHub's OpenAPI
  map or its live shape diverges, and always pass the schema — a shape
  mismatch then fails typed (`kind: "decode"`) instead of trusting an
  unchecked value.
- **Resolve `Repo` per call, not once at construction.** The client is
  stable and built once; which repository a call targets is the caller's
  decision, and `Repo.provide(other)` must actually change it.
- **One retry policy, wired at the client layer.** Every resource inherits
  it; never give a resource its own retry logic, and never build a
  proactive rate limiter — read `client.rateLimit` and pace yourself if you
  need to.
- **Catch on `GitHubError.kind`, never a resource-specific tag.** One
  taxonomy, classified once by the shared classifier (`GitHubError.fromResponse`) — a
  resource-specific error class has no successor to catch, and a real
  survey of consumers found a resource-specific tag matched almost never.
- **Prefer `GitBranch.upsert`/`GitTag.upsert` over a hand-rolled
  exists-then-create dance.** The library already resolves the
  `alreadyExists` race with a `create`-then-reset recovery; a caller
  catching `alreadyExists` itself is redoing work the library did for it.
- **Forward `PageOptions` on every paginating call; never hard-code `{}`.**
  `perPage` validates rather than clamps, so a caller asking for more than
  100 per page has a bug worth failing on at the boundary, not discovering
  in production.
- **Wrap a resource's `layer` factory in an arrow.** `Layer.effect(CheckRun,
  Effect.map(GitHubClient, (c) => make(c)))` — passing `make` directly
  throws at import time, not at layer-build
  time; every resource in the package follows this shape identically.
- **Pure classes need no layer.** `TokenPermissions.TokenPermissions`, `CheckRun.Output`,
  `PullRequestComment.CommentMarker`, `BotIdentity.BotIdentity` and `Repo.RepoRef` are built
  without one;
  construct and test them directly, and don't wrap one in a `Context.Service`
  just to gain a double — there is nothing to mock.
- **Every resource ships `makeTest`/`layerTest`.** Every unstubbed member
  dies **when run**, naming itself: calling it only builds the effect, and
  the defect is in that effect's `Exit`, so assert with `Exit`/`Cause.hasDies`
  on the run, never with `assert.throws` around the call. A value member
  (`GitHubRepository.settings`) is the dying effect itself and the double
  still builds without it. Build a partial double from the member table, not
  from a stack trace. The scripted-`fetch` harness that exercises the
  real client end to end belongs to [testing actions](testing.md).

## REST calendar versioning

Verified against the live API:

- **The client pins `x-github-api-version: 2026-03-10` on every request.**
  Without one GitHub serves its oldest
  supported calendar version (`2022-11-28`, sunset 2028-03-10). The pin is a
  `GitHubClient.Options.apiVersion` (and `GitHubApp.Options.apiVersion`)
  option, which must be `YYYY-MM-DD` (anything else dies at construction).
  **A GitHub Enterprise Server older than the default rejects it, so a client
  pointed at one must set `apiVersion`** to the newest version that server
  supports. The resolved value is `client.apiVersion`; calendar versions
  compare correctly as strings (`client.apiVersion < "2026-03-10"`).
- **The route types describe a different version than the one the client
  sends.** `client.request`'s params and `data` come from `@octokit/types`'
  generated types, which describe GitHub's oldest supported api-version, not
  the default the client pins. So a route type can claim a field —
  `merge_commit_sha` on a pull request, `has_downloads` on a repository —
  that is `undefined` at runtime. Treat a field the pinned version removed
  as absent whatever the type says, and check the version's breaking-change
  list before reading a new one.
- **A per-call header wins over the option.** Pass `x-github-api-version`
  through the typed `headers` extra (`Rest.RequestExtras`; load
  [`references/pagination-retry-errors.md`](github-api/pagination-retry-errors.md)
  before you pass one). Every resource service, `Attestation` included, goes out
  under the client's own version.
- **On the old default, GitHub adds `Deprecation`/`Sunset`/`Link` headers
  only on endpoints the new version CHANGED**. The client logs no warning for
  them; an octokit-based client prints one per call that cannot be silenced
  (its fetch wrapper logs via `request.log ?? console`). Such a warning means "this client is on an old
  calendar version", not "this route is deprecated"; the fix is the pin,
  never a logging knob.
- **A calendar-version change REMOVES response fields, and an `optionalKey`
  decodes the absence clean.** `2026-03-10` removed `merge_commit_sha` from
  pull request objects, so the `mergeCommitSha` of a `PullRequest.Info` is read from
  GraphQL `mergeCommit.oid` instead, absent until the pull request merges
  (never the speculative test-merge sha). **`get`, `update`, `list` and
  `listAssociatedWithCommit` leave it absent unless called with
  `{ mergeCommits: true }`**, which costs one GraphQL call for a merged single
  read and one per 100 merged pull requests for a list. Only that call carries
  `GraphQL.GitHubGraphQLError`: the overloads type a call without the option as
  `GitHubError.GitHubError` alone, and `upsert` never fills it. Before projecting a new
  field off a REST response, check GitHub's breaking-change list for the
  pinned version.

## Footguns

- `GitTag.latestSemver` picks the **highest parsed version**, not the most
  recently created tag — in a monorepo with independently-versioned
  packages the two disagree; scope with `prefix` to the package you mean.
  Before you pick a release's base tag, load
  [`references/resources.md`](github-api/resources.md).
- A route absent from the generated paginating-route map (e.g.
  `GitHubCommit.changedFiles`) needs its own page source — never a manual
  loop that reimplements pagination beside the one real engine. Before you
  page a route the map does not list, load
  [`references/pagination-retry-errors.md`](github-api/pagination-retry-errors.md).
- A hand-written route (release-asset upload, attestation upload) owns its
  own query parameters in the URI template — a parameter passed only as an
  argument, never templated, gets silently dropped by route expansion rather
  than rejected.
- `GitCommit` and `GitHubCommit` are easy to confuse: writing a commit onto
  a tree is `GitCommit` (Git Database API, no subprocess); reading what a
  commit says is `GitHubCommit` (the higher-level commits API).

## Out of scope — see the named page

- GitHub App authentication, token lifecycle, client constructors →
  [GitHub App tokens](github-app-tokens.md).
- Check runs and PR comments as a reporting workflow (as opposed to the raw
  member catalogue) → [action reporting](reporting.md).
- The scripted-`fetch` test harness → [testing actions](testing.md).
- Attestation upload as part of a sign/SBOM pipeline →
  [supply-chain attestation](supply-chain-attestation.md).

## Additional resources

- [references/resources.md](github-api/resources.md) — the full per-resource
  member catalogue: every service's methods, signatures and return shapes.
  Load when: you need a specific method's signature or return type for any
  of the fourteen resource services.
- [references/pagination-retry-errors.md](github-api/pagination-retry-errors.md) —
  the route-typing type-level surface (`Rest.Params`, `Rest.Data`,
  `Rest.RequestExtras`, `Rest.PaginatingRoute`), the pagination engine's
  request-budget semantics, the retry/backoff schedule, and the full
  `GitHubError`/`GraphQL.GitHubGraphQLError` classification and GraphQL-document
  mechanics. Load when: typing a route by hand, tuning a paginating call,
  debugging a retry sequence, or classifying/catching a GitHub error.
