# Pagination, retry and the error taxonomy

Load when: tuning a paginating call's request budget, debugging a retry
sequence, or classifying/catching a `GitHubError.GitHubError` or `GraphQL.GitHubGraphQLError`.
`SKILL.md` states the standards this reference explains the mechanism for.

## Route typing: the type-level surface behind `client.request`

`Rest.Route` is every REST route GitHub documents, as a `"<METHOD> <path>"`
literal — the key the whole typed surface turns on. `Rest.Params<R>` and
`Rest.Data<R>`, both generic over `R extends Rest.Route`, resolve a route
literal's parameter shape and response shape straight out of the generated
endpoint map GitHub's own OpenAPI description produces — a caller never names
a payload type by hand, and the map costs zero runtime bytes since it ships
as types only.

`Rest.Params<R>` intersects a **two-field** `Rest.RequestExtras` (`headers`,
`mediaType`) — never octokit's own, more permissive parameters type, whose
open index signature would silently accept a misspelled parameter as if it
were real. These two survive because real call sites need exactly them:
`headers` for a release asset's content type and an API version pin,
`mediaType` for a raw content read.

**A client's token only ever goes to the host it was configured with.**
There is no `baseUrl` extra: passing one is a compile error. The raw members
(`request`, `requestDecoded`, `paginate`, `paginateStream`) refuse, with a
`GitHubError.GitHubError` of `kind: "refused"`, no status and nothing sent:

- a `baseUrl`, `url`, `request` or `method` parameter that arrives through a
  cast;
- a route that resolves to another origin, whether absolute
  (`"POST https://host/…"`) or expanded from a template;
- during a paginated walk, a `Link` header whose next page names another
  origin. The walk fails rather than stopping, because a stopped walk would
  hand back a truncated collection as if it were complete.

To reach another GitHub host, build a second client configured for it. A
route whose body has a field named `url` (a webhook configuration) sends it
inside `data`, which is never read as an option.
`GitHubRelease.uploadAsset` reaches the upload host through a private
channel the built client carries, derived from the configured base.

**The test doubles refuse the same calls.** `GitHubClient.makeTest`,
`GitHubClient.layerTest` and `GitHubFixtures.layer` (from `@effected/github/testing`) apply the live client's checks before an
override or a fixture answers, and fail with the same `kind: "refused"`
error. A double has no configured base, so it is held to github.com: an
absolute-URL route on a double must name `api.github.com`. A body or GraphQL
variables that JSON cannot hold (a `bigint`, a cycle) fail the same way on a
double, `graphql` with its own error, and so do variables the document's schema
refuses. A refused call is
not recorded in `fixtures.requested`.

**Interrupting a walk aborts its in-flight page.** `paginate` and
`paginateStream` send each page in the calling fiber, so an
interrupt (an `Effect.timeout`, a cancelled caller) cancels the HTTP request
rather than leaving it running, and no further page is requested.

**Interrupting any call aborts its request.** The same holds for `request` and
`graphql`: the interrupt reaches the application's `HttpClient`, which aborts
the request, and the call returns once that request has ended, so an `Effect.timeout`
around a call is safe, and an interrupted attempt is not retried under the
default policy. A hung body read is cancelled with it. Two limits on what is
proven: the evidence is a scripted fetch behind `FetchHttpClient` (its body a
synthetic stream), not real undici sockets, and a transport that ignores its
abort signal leaves the request running on the wire. There is no `timeout` option on the client; bound a
call with `Effect.timeout`.

`Rest.PaginatingRoute` is narrower than `Rest.Route` — only the routes octokit's
pagination plugin knows how to walk, generated from its map into
`Rest.PaginatingRouteNamespaces` (route to the envelope key its items sit
under, or `null` for a bare array). Handing a non-paginating route
to `client.paginate` is therefore a **compile** error, not a runtime
surprise: the type system rejects it before the request is ever built.

## Pagination: one engine, forwarded budgets

There is exactly one pagination implementation in `@effected/github` — the
live client, the fixture test double, and `GitHubCommit.changedFiles`'s
custom page source (its route pages by file, 300/page, and isn't in the
generated paginating-route map at all) all build a page source and hand it
to the same walk. `maxPages` bounds **requests issued**, not items
collected — the walk stops rather than fetching everything and slicing.

`PageOptions.PageOptions` has `perPage` (validated between 1 and 100) and `maxPages`
(validated greater than 0). `perPage` is **validated, not clamped**: GitHub
silently caps a page at 100, so a caller asking for 250 has a bug whose
arithmetic is already wrong — failing typed at the boundary beats
discovering it in production. Every paginating method takes `PageOptions`
and forwards it; no method hard-codes `{}`.

A 409 on the **first** page reads as an empty list, because that is how GitHub
answers a commit listing on an empty repository. The rule holds on every route.
Wrap the options in `PageOptions.failOnConflict`, as in
`PageOptions.failOnConflict(PageOptions.all)`, when "I do not know" must not read
as "there are none". It sets `firstPageConflict: "fail"` and keeps the other
fields. A raw `client.paginate` of an attestation route needs it, and
`Attestation.listForSubject` passes it for you. A 409 on a later page
always fails the walk. `GitHubFixtures.layer` follows the same rule for a
`GitHubFixtures.makeRawFailure({ status: 409 })` under `paginate`.

`client.paginate` collects everything (`Stream.runCollect` over the same
walk `client.paginateStream` exposes); `client.paginateStream` is lazy in
requests, so a downstream `Stream.take` stops the walk rather than
filtering pages already fetched.

`GitTag.list` still filters client-side after fetching — GitHub has no
server-side ref-prefix filter for that endpoint — which is exactly why
`GitTag.latestSemver` exists rather than leaving callers to list-then-sort
themselves.

## Resilience: one policy, in the client; resources never retry

`RetryPolicy.RetryPolicy` is wired once, in the client layer's `{ retry?: RetryPolicy.RetryPolicy }`
option — every resource inherits it and none carries its own. Pass
`RetryPolicy.none` to turn retrying off.
Fields: `maxRetries` (0–10, default 4), `baseDelay` (default 1s), `maxDelay`
(default 30s), `respectRetryAfter` (default true), `maxServerAdvisedDelay`
(default 60s).

Only `kind ∈ {"transport", "rateLimited"}` retries; everything else fails on
the first attempt. Both `GitHubError.GitHubError` and `GraphQL.GitHubGraphQLError` satisfy a
small two-field `RetryPolicy.RetryableFailure` interface (`retryable`,
`retryAfterMillis?`) rather than `RetryPolicy` importing either error class
directly — that seam is what makes every retry decision testable against a
plain two-field literal instead of a constructed error, and what lets the
policy classify a failure without knowing which error type produced it. The
schedule is built to receive the failure that triggered the retry, which is
what lets delay be a function of the error rather than only of attempt
count. A server-advised delay (`retry-after`, in
seconds or as an HTTP date still to come, or a rate-limit reset still to come) wins outright when `respectRetryAfter` is set — unless it
exceeds `maxServerAdvisedDelay`, in which case the error is re-failed rather
than slept through: a 45-minute primary rate-limit window must surface as a
failure, not a hang. Otherwise delay is full jitter in
`[0, min(baseDelay·2^attempt, maxDelay)]`.

`client.rateLimit` is an **effect-valued property**
(`Effect<Option<GitHubClient.RateLimitSnapshot>>`), not a getter — that is what keeps
`Layer.mock`/`Partial<Shape>` stubbing meaningful for it like every other
member. There is no `RateLimiter` service and no proactive throttling, and
none should be added — a writer/reader pair coupled through an optional
service degrades the whole feature silently the moment either side forgets
to provide it. A caller that wants to pace itself reads `client.rateLimit`
and builds its own gate; the reactive path (a 403/429 classifies as
`kind: "rateLimited"` and gets the server-advised delay) already covers the
exhausted-budget case correctly.

## Errors: one `GitHubError`, classified once

`GitHubError.Kind` is a closed literal union: `notFound`, `alreadyExists`,
`rejected`, `refused`, `unauthorized`, `rateLimited`, `transport`, `decode`.
`refused` is a check in the package saying no, not GitHub (a request to another
host, an empty branch or tag name, a directory read as a file, a role name the
organization does not have), and it never carries a `status`. `rejected` is
always GitHub's own answer.
Classification happens once, in the `GitHubError` module's shared classifier, reached
through `GitHubError.fromResponse(operation, { status, headers?, body? },
nowMillis)` for a raw response (the client's own transport calls it for every
failed REST answer) — nothing else in the package inspects a status
code. In a test, record a raw response with `GitHubFixtures.makeRawFailure({ status,
headers?, body? })` on `GitHubFixtures.layer` and it is classified the same
way at call time.
`retryable` is a derived getter over `kind`, not a stored field.

Functions of the module cover every hand-construction site: `GitHubError.notFound(operation,
subject)` (status 404), `.alreadyExists(operation, subject)` (status 422),
`.rejected(operation, status, reason)`, `.refused(operation, reason)` (no status),
`.decodeFailed(operation, reason, cause?)`.
Two predicate builders serve `Effect.catchIf` guards: `.hasKind(...kinds)`
routes on `kind`, and `.hasValidationCode(...codes)` routes on a 422's
validation entries. Both, and the plain predicate `.isBadCredentials` (a 401),
take any value and narrow it to the `GitHubError` they match. So each works on
a mixed channel: a `GraphQL.GitHubGraphQLError` is never matched, even one of
the same `kind`, and it stays in the channel with every `GitHubError` the
predicate did not match.

A 422 carries GitHub's `data.errors[]` as `validation:
ReadonlyArray<GitHubError.ValidationEntry>` (`resource`, `field`, `code`,
`message`, all optional), absent when GitHub sent none. `GitHubError.ValidationCode`
names the six documented codes — `missing`, `missing_field`, `invalid`,
`already_exists`, `unprocessable`, `custom`. Only `already_exists` has a
`kind` of its own (`alreadyExists`); the other five classify as `rejected`,
so branch on `hasValidationCode` when the distinction matters, never on
`reason`. `missing` is not `notFound`: it names a resource the request
referred to (a commit sha, an assignee), not the one it acted on. Some 422s
("Update is not a fast forward") are prose only and carry no `validation`.

`GraphQL.GitHubGraphQLError` has the same `kind` vocabulary and keeps
`errors: ReadonlyArray<{message, type?, path?}>`. Its `refused` is a variable
the document's `variables` schema refuses, or one JSON cannot hold, such as a
`bigint` or a cycle: nothing is sent and nothing is retried. Build one with `GraphQL.errorRefused(operation, reason)`. `GitHubApp.GitHubAppError` (auth) and
`TokenPermissions.TokenPermissionError` (the pure comparator) are separate classes — see
[GitHub App tokens](../github-app-tokens.md) for `GitHubApp.GitHubAppError` and `resources.md` for
`TokenPermissions`.

Five modules declare an error of their own, which one or a few operations raise:

| Error | Raised by | When |
| --- | --- | --- |
| `Repo.InvalidRepoRefError` | `Repo.parse`, `.parseResult`, `.layerFromSlug`, `.layerFromConfig` | The slug is not `owner/repo`; `input` holds it |
| `ChangelogInfo.InvalidChangelogRefError` | `commit` and `pullRequest` of `ChangelogInfo` | The sha is not 4 to 64 hexadecimal characters, or the number is not a positive integer; nothing is sent |
| `GitCommit.TreeTruncatedError` | `GitCommit.readTree` | GitHub cut the tree off. Read it one directory at a time, with `recursive: false` |
| `WorkflowArtifact.ArtifactGoneError` | `WorkflowArtifact.download` | The artifact has expired |
| `WorkflowDispatch.RunTimeoutError` | `WorkflowDispatch.dispatchAndWait` | The run was not seen to finish before `timeout` |

**Migration caveat**: a consumer that today catches a resource-specific
error tag will catch `GitHubError.GitHubError` after porting — across a real survey of
consumer repos, a resource-specific tag was matched exactly once, and that
call site disappears entirely once it moves onto `GitBranch.upsert`.

## GraphQL is a client member, not a separate service

`client.graphql(document, variables)` encodes the variables, posts the
document, and decodes the response, each through a schema of the document —
there is no separate GraphQL layer to wire. One call builds a
`GraphQL.Document<A, V>` and infers both types, `V` from `variables` and `A`
from `response`:

```ts
import { GraphQL } from "@effected/github";
import { Schema } from "effect";

const OwnerLogin = GraphQL.makeDocument({
  name: "ownerLogin",
  document: `query ($owner: String!) { repositoryOwner(login: $owner) { login } }`,
  variables: Schema.Struct({ owner: Schema.String }),
  response: Schema.Struct({ repositoryOwner: Schema.NullOr(Schema.Struct({ login: Schema.String })) }),
});
```

- Declare every variable the document does, `$first` and `$after` of a
  connection included: a key the schema does not declare is dropped before
  the request.
- A document that declares no variables leaves `variables` out and is called
  with `{}`.
- An open `input` is `Schema.Record(Schema.String, Schema.Unknown)`.
- A codec encodes on the way out: a field of `Schema.DateFromString` takes a
  `Date` and sends its string.

A decode failure never escapes as a raw schema error — it is normalized to
`GraphQL.GitHubGraphQLError { kind: "decode" }` with the schema error on `cause`.
The kit owns the documents its own resources need (`GitBranch.createLinked`,
`GitHubIssue.linkedIssues`, `PullRequest.setAutoMerge`); a consumer with its
own GraphQL domain builds its own `GraphQL.Document` and gets the same typing
and error taxonomy without this package knowing about its schema.

## Layers wrap the factory in an arrow

Every resource module's `layer` is `Layer.effect(<Name>, Effect.map(GitHubClient,
(client) => make(client)))` — never `Effect.map(GitHubClient, make)` passed
directly. Passing the factory directly throws "Cannot access 'make' before
initialization" **at import time**, with a clean typecheck: the layer's
initializer runs while the module body is still evaluating, and `make` is
declared further down the file. Wrapping it in an arrow defers the read to
when the layer is *built*. Every resource module in the package follows this
shape identically — treat any new resource that skips the arrow as a defect,
not a style nit.
