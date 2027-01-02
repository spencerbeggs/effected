# @effected/github

Typed GitHub REST and GraphQL over the package's own transport and the
application's `HttpClient`, keyed by `@octokit/types`' route map (types only;
GraphQL is sent as `POST /graphql` with a `data: { query, variables }` body,
and on GitHub Enterprise Server to `/api/graphql`): one client
service, one error taxonomy, one retry policy, one pagination engine, and
twenty-odd resource services on top — branches, tags, commits, contents,
issues, pull requests, comments, checks, releases, workflow dispatch,
attestations, and the configuration-write six (secrets, variables, rulesets,
deployment environments, security toggles, code scanning). It also owns GitHub
App authentication and the libsodium sealed box GitHub's secrets
API demands (in-house copies of audited `@noble` code, no third-party crypto dependency). It owns route expansion, the request call and the
`Link`-header walk itself, so no `@octokit/*` package runs in a consumer's
bundle, ends its spans without success values through `@effected/telemetry`
(a runtime dependency), and signs the App JWT with `@effected/jwt` over core
`effect/jose` (so App auth runs on Workers too, and its layers require core's
`Signature` service); `@octokit/rest` and `@octokit/auth-app`
are deliberately absent and must never be reintroduced. `@effected/semver` is
there for the `latestSemver` method of `GitTag`. The package also holds GitHub's
[issue-reference grammar](#issue-references), which needs no client.

## Import

```ts
import { GitHubClient, GitHubError, PullRequest, Repo, RepositoryPatch, Rest } from "@effected/github";
```

The root exports one namespace per module, and each module is also a subpath
(`import * as GitHubClient from "@effected/github/GitHubClient"`). A service is
the class of the same name inside its namespace: `yield* GitHubClient.GitHubClient`
is the client service, `GitHubClient.layerFromToken` its layer and
`GitHubClient.Options` a type of it. The test clients come from
`@effected/github/testing`. Nothing here needs a platform package —
authentication is a `Redacted<string>` token or App credentials, and the
transport is the application's `HttpClient` (`FetchHttpClient.layer` at the edge).
App credentials also need a `Signature` layer (see `GitHubApp` below).

## Feature surface

| Reach for | When |
| --- | --- |
| `GitHubClient` | any route at all, including ones no resource service wraps — `request`, `paginate`, `paginateStream`, `graphql` |
| `Repo` | naming which repository a call targets; every resource method carries it in `R`, resolved per call |
| `GitHubApp` | minting, scoping and revoking installation tokens from App credentials, or building a client from them (as an installation, as the app itself, or from a token cached across request scopes) |
| `InstallationTokenStore` | the seam that keeps installation tokens between request scopes (a Worker's KV, a Durable Object), for `GitHubApp.cachedToken` |
| `GitHubUserAuth` | acting as a user: the OAuth web flow's code exchange, token refresh and grant revocation |
| `ActionsOidc` | verifying a GitHub Actions OIDC token a workflow presents to your service, into typed claims |
| `GitHubRepository` | repository settings: read, patch, apply a config blob, default branch, node id, owner type, topics |
| `GitBranch`, `GitTag`, `GitCommit` | git-data plumbing — refs, trees, commits, committing files through the API without a checkout |
| `GitHubCommit`, `GitHubContent` | reading commit summaries, comparisons and changed files; reading a file at a ref |
| `PullRequest`, `PullRequestComment`, `GitHubIssue` | PR/issue lifecycle, marker-keyed comments, linked issues, auto-merge |
| `CheckRun` | reporting a job's verdict on a commit, ideally through the `withCheckRun` bracket; reading the runs on a commit |
| `AuthenticatedApp` | the app itself (`GET /app`), its webhook delivery log and redelivery, uninstalling — over `GitHubApp.layerAppClient` |
| `GitHubRelease` | creating/updating releases and uploading assets |
| `WorkflowDispatch` | triggering a workflow and polling the run it started |
| `WorkflowArtifact` | downloading an artifact a workflow run uploaded, by id, from outside the run |
| `Attestation`, `ArtifactMetadata` | uploading a Sigstore bundle to GitHub, listing attestations for a subject digest |
| `RepositorySecret`, `RepositoryVariable`, `Ruleset`, `DeploymentEnvironment`, `RepositorySecurity`, `CodeScanning` | writing a repository's configuration, repeatedly, across a fleet |
| `TokenPermissions` | checking a token's grants against what an operation needs, before the call fails at GitHub |
| `GitHubError`, `RetryPolicy`, `GitHubClient.RateLimitSnapshot` | routing failures and tuning retry |
| `IssueReferences.collectReferenceLists`, `.harvest`, `.parseClosingList` and the rest of the [issue-reference grammar](#issue-references) | reading `Closes #12` out of a commit message, PR body or changelog, with no client |
| `GraphQL.makeDocument` | a typed GraphQL query — a name, a document, a variables schema and a response schema |
| `Repo.RepoRef`, `BotIdentity`, `PullRequestComment.CommentMarker`, `PageOptions`, `CheckRun.Output` | pure values that need no layer |

Task-level guides live elsewhere: [GitHub API](../../actions/references/github-api.md) teaches calling the API,
[GitHub App tokens](../../actions/references/github-app-tokens.md) teaches App auth end to end. This file is the surface map.

## The route is the key

`client.request("GET /repos/{owner}/{repo}", { owner, repo })` types both the
parameters and the returned `data` from the route literal alone. No
`operation: string`, no callback, no type parameter, **no cast** — the design
property the whole package is organized around, and worth stating to a caller
tempted to reach for `as`.

- **`Rest.Params<R>`** intersects a two-field `Rest.RequestExtras` (`headers`,
  `mediaType`), deliberately not octokit's `RequestParameters` — that carries
  an index signature and accepts every typo. **The token never leaves the
  configured base**: there is no `baseUrl` extra (passing one is a compile
  error), and `request`, `requestDecoded`, `paginate` and `paginateStream`
  refuse a cast `baseUrl` / `url` / `request` / `method`, an absolute-URL
  route on another origin, and a pagination `Link` header naming another
  origin, each as `GitHubError` `kind: "refused"` with nothing sent. A
  request to another GitHub host is a second client configured for it; a
  body field named `url` (a webhook config) goes inside `data`. The client
  doubles (`makeTest`, `layerTest`, `GitHubFixtures.layer`) refuse the same calls with
  the same error, held to github.com's API host, and refuse a body or GraphQL
  variables JSON cannot hold (a `bigint`, a cycle), and variables the document's
  schema refuses, as the live client does. **Interrupting any call
  (`request`, `paginate`, `paginateStream`, `graphql`) interrupts its request on
  the application's `HttpClient`, body read included, and is not retried, so
  `Effect.timeout` around a call is safe**. `Rest.Data<R>`,
  `Rest.Response<R>`, `Rest.Route`, `Rest.PaginatingRoute` and `Rest.Item<R>` are the
  rest of the type vocabulary.
- **A route outside the generated map goes through `requestDecoded(route,
  params, schema)`, and the schema is mandatory** — the escape hatch is from the
  route table, never from typing. Two real cases: release-asset upload and the
  attestation calls, whose answers the route types do not describe.
- **A hand-written route owns its query parameters in the template.** Nothing
  outside the map tells the client that `name` is a query parameter, so
  `assets{?name}` must spell it or route expansion drops it and GitHub answers 400.

## Core API

- **`GitHubClient`** — `Context.Service` with `request`, `requestDecoded`,
  `paginate` (array), `paginateStream` (`Stream`), `graphql`, and
  `rateLimit: Effect<Option<GitHubClient.RateLimitSnapshot>>`. Layers:
  `layerFromToken({ token: Redacted, retry?, baseUrl?, userAgent?, apiVersion? })`
  — every layer requires the application's `HttpClient.HttpClient` in `R`
  (`FetchHttpClient.layer` at the edge; `ActionRuntime.layer` already provides
  one): a plain client, with no base URL, credential or retry of its own. Every request pins `x-github-api-version` (`apiVersion`, default
  `"2026-03-10"`, must be `YYYY-MM-DD`; a per-call header wins; read back as
  `client.apiVersion`). **A GitHub Enterprise Server older than the default
  must set `apiVersion`.** The route types describe GitHub's oldest
  api-version, not the default, so `client.request` types can claim fields
  (`merge_commit_sha`, `has_downloads`) that are `undefined` at runtime;
  `layerFromConfig()`, which reads through the ambient `ConfigProvider` (not
  `process.env`) and fails with core's `ConfigError` — an honest "no token is
  configured", where the surface it replaced failed with a wire-failure type.
  **The App-authenticated layer is `GitHubApp.layerClient`, not a third layer
  here**, so a token-only consumer never links the JWT signer; a reachability
  test pins that.
- **`Repo`** — `Repo.RepoRef` is the pure `{ owner, repo }` value
  (`Repo.parse("owner/name")` → `Effect<…, Repo.InvalidRepoRefError>`,
  `Repo.parseResult` for the sync `Result`, `Repo.makeRef(owner, repo)`).
  `Repo.Repo` is the service every resource
  method requires in `R`; `Repo.layer(ref)`, `Repo.layerFromSlug`,
  `Repo.layerFromConfig`, and **`Repo.provide(ref)`** to run one effect against a
  different repository. **Resolution is per call, not at layer construction** —
  that is precisely what makes the scoped override work.
- **`GitHubError`** — `GitHubError.GitHubError` is one error for every REST resource: `kind` (`notFound |
  alreadyExists | rejected | refused | unauthorized | rateLimited | transport | decode`),
  `operation`, `reason`, optional `status`, `retryAfterMillis`, `validation`,
  `cause`. Classification happens **once**, in the `GitHubError` module's shared
  classifier, reached through
  `GitHubError.fromResponse(operation, { status, headers?, body? }, nowMillis)`
  (a REST answer, which the client's transport passes for every failure: header names in any case, `nowMillis` required because it
  turns a rate-limit reset into a delay); nothing else in the package reads a
  status code. `refused` is a check in the package saying no, with no `status`:
  a request to another host, an empty branch or tag name, a directory read as a
  file, a tag that resolves to no commit. `rejected` is always GitHub's answer. `GitHubError.hasKind(...kinds)`
  builds a predicate for `Effect.catchIf` that takes any value and narrows to a
  `GitHubError` of those kinds, so it works on a channel that also holds a
  `GraphQL.GitHubGraphQLError`, and
  `GitHubError.hasValidationCode(...codes)` does the same over a 422's
  `validation` entries (`GitHubError.ValidationEntry`, codes named by
  `GitHubError.ValidationCode`) — only `already_exists` gets its own `kind`, so the
  other codes are read there, never out of `reason`. GraphQL fails with `GraphQL.GitHubGraphQLError`
  (carries `errors: GraphQL.ErrorEntry[]`; `kind: "refused"` for a variable the
  document's schema refuses or JSON cannot hold, with nothing sent), App auth with `GitHubApp.GitHubAppError`
  (`kind: jwt | token | permission | revoke | identity | installation`), and the pure
  comparator with `TokenPermissions.TokenPermissionError`.
- **`RetryPolicy` / `GitHubClient.RateLimitSnapshot` / `PageOptions`** — `RetryPolicy.standard`
  and `RetryPolicy.none`, values of the class `RetryPolicy.RetryPolicy`, with `retries(failure)` and `delayFor(failure, attempt, random)`
  as pure functions; **the retry lives in the client and resources never retry**.
  `PageOptions.all` and `PageOptions.first(perPage)` bound a walk; every list
  read in the package paginates, and a first-page-only read is a bug class here,
  not a shortcut. A 409 on the first page is an empty list (an empty
  repository's commits) unless the options say `firstPageConflict: "fail"`, which
  `PageOptions.failOnConflict(options)` sets.
- **`GitHubApp`** — `token(request)` and `scopedToken(request)` (the scoped form
  revokes on scope close), `revoke`, `identity`, `botUser({ slug, installationToken? })` → `BotUser { id, login }` (the strict read: it fails where `identity` omits the id; `identity` fails on an app reply with no slug), `installations`. `GitHubApp.TokenRequest`
  is `{ appId, privateKey: Redacted } & { installationId?, owner?, permissions?, repositories?, repositoryIds? }`.
  `permissions` (`{ contents: "read" }`) and `repositories` (names without the
  owner) or `repositoryIds` narrow the token. An empty map or list, and names
  together with ids, are refused with `kind: "token"` before anything is sent;
  a permission the installation lacks, or has at a lower level, is
  `kind: "permission"`, matched on GitHub's wording, so a changed wording would
  be `token`. `status` on a `GitHubApp.GitHubAppError` is GitHub's HTTP status when GitHub
  answered with a failure, so read it there and not off `cause`.
  `GitHubApp.InstallationToken` carries `permissions`, `isExpired(nowMillis, skew?)` and
  `botIdentity()`. `GitHubApp.layer` / `GitHubApp.layerWith` and the App client layers
  below require core's `Signature` and the application's `HttpClient` in `R`
  (the methods themselves need nothing). No HTTP layer supplies `Signature`, so
  a missing-`Signature` type error means the first half of this edge is absent:

  ```ts
  // Node: "@effect/platform-node/NodeCrypto" and "@effect/platform-node/NodeHttpClient"
  const NodeEdge = Layer.mergeAll(NodeCrypto.layerSignature, NodeHttpClient.layerUndici);

  // Workers, or any runtime with WebCrypto: "effect/crypto" and "effect/http"
  const WebEdge = Layer.mergeAll(
    Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
    FetchHttpClient.layer,
  );

  const AppLive = GitHubApp.layer.pipe(Layer.provide(NodeEdge));
  ```

  `appId` takes the client id (`Iv…`, which GitHub recommends) or the numeric
  app id as a string; it is sent as the JWT's `iss`, and there is no `clientId`
  field.
  Three client layers:
  - **`GitHubApp.layerClient(request, options?)`** — authenticated as an
    installation; mints on build, re-mints a minute before expiry, revokes on
    release.
  - **`GitHubApp.layerAppClient(credentials, options?)`** — authenticated as
    the app itself with an App JWT (signed locally, re-signed a minute before
    its nine-minute expiry, nothing to revoke). It reads `credentials` again for
    each signature, so a changed key needs no new layer. It reaches only `/app`, `/app/*`
    and the three JWT-only `…/installation` lookups — a webhook redelivery
    sweep is the motivating use, typed by the `AuthenticatedApp.AuthenticatedApp` service:
    `layer` over this client gives `get`, an effect → `AppInfo` (`id`, `slug?`,
    `name`), `deliveries({ status?, page? })` → a lazy
    `Stream<DeliveryAttempt>` (stop it early with `Stream.takeWhile`),
    `delivery(id)`, `redeliver(id)` and `uninstall(installationId)`. Ids are
    decoded as safe integers, so one past 2^53 fails the read instead of
    rounding.
  - **`GitHubApp.layerCachedClient(request, options?)`** — over
    `GitHubApp.cachedToken(request)`, for a program that authenticates per
    request scope (a Worker handling a webhook). The token lives in an
    `InstallationTokenStore` per installation and scope (`installationId` is
    required), under a string key: the id, and for a narrowed token `:` and 16
    hexadecimal digits. To delete an installation's tokens, delete the key equal
    to the id and the keys that begin with `<id>:`. Keep the colon: `42` as a
    prefix also matches installation 421. A request is answered only with a token asked for with
    the same scope, even by a store that drops part of the key. The token is
    reused while it has `margin` (five minutes by default) to
    live, and is **never revoked** — another scope may be using it. A store
    failure never fails the call; an undecodable stored value is a miss. Concurrent
    misses for one scope in one process mint once; two isolates may both mint. The stored value holds the raw token, so
    encryption is the store's job. `options` configure the client, not the
    mint: on GHES provide `GitHubApp.layerWith({ baseUrl })` at the edge.

  Concurrent requests on a spent credential rotate once. The `privateKey` of `GitHubApp.Credentials`
  takes PKCS#1 (what github.com hands out) or PKCS#8 on every runtime, and
  escaped `\n` newlines from a one-line environment variable. `GitHubApp.Installation`
  carries `account` (login), `accountType`, `accountId`, `suspendedAt`
  (`Option`) and `updatedAt` when GitHub sends them; an unreadable optional
  field is omitted, never a failure.
- **`ActionsOidc`** — plain values, no service: `ActionsOidc.ISSUER`,
  `verify`, `testClaims`, the `Claims` class and the `VerifyOptions` type. `ActionsOidc.verify(token, { audience, clockTolerance? })`
  → `Effect<ActionsOidc.Claims, JwtError.JwtError, JwksResolver.JwksResolver | Signature.Signature>` (from `@effected/jwt`
  and `effect/crypto`; provide `JwksResolver.layer` and the `Signature` layer at the edge). It is `@effected/jwt`'s `Oidc.verify`
  pinned to GitHub's issuer. It verifies against GitHub's JWKS
  for the github.com Actions issuer only (GHE.com and GHES issuers are
  `wrongIssuer`), with a **mandatory, non-empty audience**, then decodes
  camelCase claims with numeric ids (`repositoryId`, `runId`, ...). **Authorize
  on immutable ids** — `repositoryId` or `repositoryOwnerId` plus
  `jobWorkflowRef` — never the `repository` name: a deleted repository's name
  can be registered again by someone else. `refProtected` is a boolean decoded
  from the wire's `"true"`/`"false"`, and a token whose `ref_protected` is
  anything else or absent fails as `claims`, so it is never defaulted.
  `refType` is `"branch"` or `"tag"`; `baseRef` and `headRef` are a pull
  request's refs and empty strings outside one. To gate a privileged action on
  the ref (only protected-branch runs may write a shared build cache, say),
  require `refProtected` **in addition to** the ref policy, never instead of
  it: a protected tag carries `refProtected: true` too, and so does every other
  protected branch, so check `refType === "branch"` and keep any branch
  allowlist on `ref`.
  `ActionsOidc.testClaims(overrides?)`
  is a wire-shaped payload for tests, signed with `@effected/jwt/testing`'s
  `TestIssuer`. The module does not reach the REST transport.
- **`GitHubUserAuth`** — the OAuth web flow a GitHub App or OAuth App uses to act
  as a user. `GitHubUserAuth.GitHubUserAuth` is a `Context.Service` with `exchange({ code, codeVerifier?, redirectUri? })`
  → `GitHubUserAuth.Tokens`, `refresh({ refreshToken })` → `GitHubUserAuth.ExpiringTokens` and
  `revokeGrant({ accessToken })` → `void`, each failing `GitHubUserAuth.GitHubUserAuthError`. It
  sends through the application's `HttpClient` (required in `R`), never through
  `GitHubClient`, so a Worker that only signs users in links neither the REST
  transport nor the JWT signer. A network failure is `GitHubUserAuth.GitHubUserAuthTemporaryError` whose `cause` is a
  credential-free `GitHubTransportError` (a fixed message and a reason tag).
  `GitHubUserAuth.layer({ clientId, clientSecret, tokenUrl?, apiUrl?,
  apiVersion?, userAgent?, timeout? })` takes the secret as `Redacted` (`timeout`
  defaults to ten seconds; the URLs are for GitHub Enterprise Server); doubles are
  `makeTest` and `layerTest`. `GitHubUserAuth.Tokens` is the union of
  `ExpiringTokens` (access and refresh tokens, `expiresAt`,
  `refreshTokenExpiresAt`, `isExpired(now, skew?)`, `isRefreshExpired(now, skew?)`)
  and `NonExpiringTokens` (an app that does not expire user tokens),
  discriminated on `expiry`. Both encode to JSON for persistence, with the tokens as
  plain strings and the times as ISO instants; encrypting that at rest is the
  caller's job. `GitHubUserAuthFinalError` (`operation`, `code`, `description?`,
  `status`, `remedy: "reconnect" | "reconfigure"`) is a refusal, including the
  HTTP 200 `error` body GitHub answers a bad code or refresh token with.
  **Branch on `remedy`, never on the tag alone:** `incorrect_client_credentials` is
  final too, and a handler that drops tokens on every `GitHubUserAuthFinalError` signs
  everyone out the moment the client secret is rotated.
  `GitHubUserAuthTemporaryError` (`operation`, `kind: "network" | "timeout" | "status" |
  "malformed"`, `status?`, `cause?`) means retry later and keep the tokens. One
  temporary failure has already spent the refresh token: GitHub rotates it on every
  refresh it processes, so a refresh that failed after reaching GitHub answers
  `bad_refresh_token` when retried, and the user signs in again. No secret, code,
  verifier or token appears in an error message, a kept cause or a span: each call
  is one span, `effected.github.GitHubUserAuth.<operation>`, with no HTTP client
  span under it. The span has `http.response.status_code` once the whole response
  has arrived, so a call that failed on the network or timed out has none.
- **`BotIdentity`** — `BotIdentity.fromApp({ appSlug, appUserId? })`, `BotIdentity.githubActions`, and
  `signoff` on the `BotIdentity.BotIdentity` they answer, which renders the DCO trailer. A commit made through the Git Data
  API bypasses `git commit -s`, and a hand-built trailer fails late as a red DCO
  check.
- **`GitHubRepository`** — `settings`, `updateSettings(patch)`, `defaultBranch`,
  `nodeId`, `ownerType`, and `applySettings(record)` → `AppliedSettings`, which
  reports the REST and GraphQL keys that **actually went out**, in the caller's
  own names, plus `ignored`: keys neither API accepts (checked against a REST
  key list generated from GitHub's OpenAPI description), which are **not sent**
  — the REST PATCH would ignore them and answer 200; a key a later
  api-version removed is ignored only for a client pinned at or past it.
  `applySettings(record, { unknownKeys: "send" })` forwards an undescribed key
  instead (a setting GitHub ships before its description does) and names it in
  `AppliedSettings.unverified` as well as `rest`: a 200 does not say GitHub
  used it. A removed key stays ignored and GraphQL-only keys still route to
  GraphQL. Settings travel as the `data` body, so no key is ever read as
  a request option; an option name (`baseUrl`, `url`, `headers`, `request`,
  `data`, ...), `owner`, `repo` and `__proto__` are never sent and land in
  `ignored`. A `GitHubFixtures.layer` records the PATCH params as
  `{ owner, repo, data }`. `topics` reads the topic set; `setTopics(names)` replaces it
  (`[]` clears) and returns the set GitHub **stored**, lowercased — record
  that, not `names`, as applied state. `GitHubRepository.Settings` is `Rest.Data<"GET /repos/{owner}/{repo}">`;
  `RepositoryPatch.RepositoryPatch` is the PATCH route's params minus `owner`/`repo` and the
  `Rest.RequestExtras` transport knobs (`headers`, `mediaType`);
  `GitHubRepository.graphqlOnlySettings`, `.securityAnalysisStatusFields` and
  `.transformSecurityAndAnalysis` are the normalization vocabulary.
- **`RepositoryPatch.makeUnsafe(draft)` / `RepositoryPatch.Draft`** — the supported spelling
  for "apply only what was configured". Octokit spells an optional field
  `has_issues?: boolean` with no `| undefined`, so under
  `exactOptionalPropertyTypes` a consumer's `Partial<T>` does not assign to
  the patch type at all without an `as`.
  `Draft` accepts explicit `undefined`; `makeUnsafe` **drops
  unset keys rather than sending `undefined`**, which is what PATCH semantics
  need — an absent field means "leave it alone", a present `undefined` is a
  value. **Documented residual:** a key-by-key loop (`draft[key] = source[key]`
  over a union `key`) still defeats TypeScript's correlation between two indexed
  accesses, and no helper fixes that — build the draft as a literal where you
  can. The single cast in the package lives inside this function.
  `makeUnsafe(draft, { extra })` (`RepositoryPatch.Options`,
  `RepositoryPatch.Extra`) carries settings octokit's types do not declare yet,
  verbatim, while the draft stays type-checked: a known key is a compile error
  in a literal `extra` and refused at runtime (a GraphQL-only key too,
  and a `RepositoryPatch.ReservedKey` in the draft or the extra: a
  request option, `owner`, `repo` or `__proto__`).
  The refusal is a `RepositoryPatch.RepositoryPatchError` with the `key` and a `kind`
  (`"declared"`, `"graphqlOnly"`, `"reserved"`): `makeUnsafe` throws it, and
  `RepositoryPatch.makeResult` answers it in a `Result`, for keys that come from
  data such as a settings file.
  GitHub may ignore an extra silently, so read it back when it matters.
- **`GitBranch` / `GitTag`** — `create`, `upsert` (`GitBranch.upsert` answers
  `GitBranch.Outcome`: `"created" | "reset"`), `exists`, `sha`/`shaOption`, `reset`,
  `delete`, `list`, `resolve`, `GitBranch.createLinked` (the GraphQL
  issue-linked-branch mutation), and `GitTag.latestSemver({ prefix?,
  includePrerelease?, extract? })` → `Option<GitTag.SemverTag>` over `@effected/semver`.
  **`kind: "alreadyExists"` is what makes these upserts implementable without a
  second existence check** — prefer the upsert to catching it yourself.
- **`GitCommit`** — `get(sha)` → `GitCommit.CommitRef`, `readTree(tree, { recursive? })` →
  every `GitCommit.TreeEntry { path, mode, type, sha, size? }` of a commit, a branch or a
  tree (a tree GitHub cut off fails with `GitCommit.TreeTruncatedError`, so a path that is
  not in the answer is not in the tree; read one level at a time with
  `recursive: false` then), `createTree({ changes, baseTree? })`,
  `createCommit({ message, tree, parents })`, `commitFiles({ branch, message,
  changes })` (each returns `GitCommit.CreatedCommit` `{ sha, htmlUrl }`; a reply with no
  `html_url` fails `kind: "decode"` after the commit, and the branch move, have
  landed, so do not commit again), over a `GitCommit.FileChange` union of `FileContent` (with `FileMode`
  `100644 | 100755 | 120000`) and `FileDeletion`. **Never spell a rebase as
  `GitBranch.upsert` then `commitFiles`**: that leaves a window in which the
  branch *is* the base, an open PR from it has an empty diff, and GitHub
  auto-closes it — a consumer lost a release PR to a ~3-second window while the
  run stayed green. Build the commit first and `upsert` once, to the finished
  sha.
- **`GitHubCommit` / `GitHubContent`** — `get`, `list`, `compare` →
  `GitHubCommit.CommitComparison`, `changedFiles` (a route octokit does not list as
  paginating, walked by the same one pagination engine); `getFile` /
  `getFileOption(path, { ref? })`.
- **`PullRequest`** — `get`, `list`, `listFiles`, `listAssociatedWithCommit`,
  `create`, `update`, `upsert` → `PullRequest.Upserted { pullRequest, created }`,
  `merge({ method?, commitTitle?, commitMessage? })`, `addLabels`,
  `requestReviewers`, and `setAutoMerge(pullRequest, method | "off")` — GraphQL,
  so it fails with `GraphQL.GitHubGraphQLError`. **`mergeCommitSha` is absent unless you
  pass `{ mergeCommits: true }`** to `get`, `update`, `list` or
  `listAssociatedWithCommit`; only that call can fail with `GraphQL.GitHubGraphQLError`,
  and the overloads type it so. Without the option the error is `GitHubError.GitHubError`
  alone. What the calls take has names to annotate with, in `PullRequest`:
  `GetOptions`, `ListOptions`, `CreateOptions`, `UpsertOptions`, `Patch`,
  `UpdateOptions`, `MergeOptions`, `ListAssociatedWithCommitOptions`,
  `ListMergeStatesOptions`, and the type `MergeMethod.MergeMethod`.
- **`PullRequestComment` / `PullRequestComment.CommentMarker`** — `create`, `upsert(issueNumber,
  marker, body)`, `find`, `delete`. The marker is the existence check, appended
  in exactly `upsert`'s spelling; **two spellings of one sentinel is a duplicate
  comment every run**, invisible until it has happened a dozen times.
- **`GitHubIssue`** — `get`, `list`, `close(number, reason?)`, `comment`,
  `label(name)` → `Option<GitHubIssue.Label>` (adding a label GitHub does not know
  creates it, so ask first to add only labels that exist),
  `commentOnce(issueNumber, marker, body)` → `GitHubIssue.CommentOnceResult { wrote,
  comment }`, `linkedIssues(prNumber)` and `isCrossReferencedBy` (both GraphQL,
  both read past the first page).
  **`commentOnce` creates or skips and never edits**; `upsert` edits in place.
  Pick by what the comment *is*: a status comment must converge on current
  truth, a one-time announcement must never be rewritten. Do not substitute
  `isCrossReferencedBy` for the marker — an issue reached through `linkedIssues`
  is cross-referenced from the moment the PR named it, so that check is already
  `true` before anything has been said. The remaining race (two runs both miss
  the marker, both post) is named, not designed away.
- **`CheckRun`** — `create(name, headSha, { status?, externalId?, detailsUrl?, output?, actions? }?)`
  (in progress by default, or `"queued"`), `get`, `update(id, output, { status?,
  detailsUrl?, actions? }?)` (completing stays on `complete`),
  `complete(id, conclusion, output?, { detailsUrl?, actions? }?)` (both answer the
  run as a `CheckRun.CheckRunRef`, and fail `kind: "decode"` on an answer they cannot read,
  after the write has landed: catch that kind where the write is all you need,
  and do not send it again), `updateIfOpen(id, output?, options?)` → `{ updated, run }`
  (reads the run and skips the PATCH when it has completed; the read and the
  write are two requests, so a completion landing between them is still
  overwritten, and GitHub can then leave the run open with its conclusion
  set: test the answer with `run.reopened` and complete the run again),
  `list(ref, { checkName?, appId?, status?, filter?, page? }?)`
  → `CheckRun.CheckRunRef[]` (GitHub's default `filter` is `latest`, newest per name),
  `findByExternalId(headSha, name,
  externalId)` → `Option<CheckRun.CheckRunRef>` (every run of the commit by name,
  newest by id; `""` is none), and **`withCheckRun(name, headSha, use)`**,
  a bracket handing `use` an `id` and a `conclude` callback. `conclude`
  **records, it does not send**: the finalizer writes the verdict exactly once,
  on whichever path `use` leaves by, so an explicit conclusion survives a later
  failure or an interrupt. After an interrupt the write has 30 seconds, then the
  interrupt goes through and the run may stay open. It takes `complete`'s options as its third argument,
  and its error channel is `never`. **Buttons**: `actions` on any of these writes
  takes up to three `CheckRun.Action.make({ label, description, identifier })`
  (at most 20, 40 and 20 characters), shown once the run completes. A fourth
  does not compile; decode a list of unknown length with the `CheckRun.Actions`
  schema. A click arrives as a `check_run` webhook with action
  `requested_action`, which your App handles. `CheckRun.Output` is
  pure, with `truncated()`; the module holds `CheckRun.LIMIT_BYTES = 65535`,
  `CheckRun.MAX_ANNOTATIONS = 50` and `CheckRun.TRUNCATION_NOTICE`.
  `CheckRun.CheckRunRef` reports `status` and `conclusion` as literal sets (the
  conclusion adds `stale`, which only GitHub sets), `headSha`, `nodeId`,
  `startedAt`, `completedAt`, `checkSuiteId` and `output` (title, summary,
  annotation count). `url` is the **web** URL; `apiUrl` is the REST one and
  `htmlUrl` keeps GitHub's `null`.
- **`GitHubRelease`** — `create`, `getByTag`/`getByTagOption`, `list`, `update`,
  `uploadAsset(release, { name, data, contentType, label? })` (a hand-written
  route with two URI-template spellings, because an absent `label` would expand
  to a dangling `&`; the upload host is derived from the client's configured
  base — `uploads.github.com` on github.com, `https://<host>/api/uploads` on
  GitHub Enterprise Server — and a release whose `uploadUrl` names another
  origin fails `kind: "refused"` before anything is sent), `listAssets`.
- **`WorkflowArtifact`** — `download(artifactId, { maxBytes })` → the zip's bytes.
  An expired artifact fails with `WorkflowArtifact.ArtifactGoneError`, an archive over the limit
  with `ResponseBody.HttpBodyTooLargeError` from `@effected/http`. The bytes come from a
  storage host in a second request that carries no token, and the signed address
  GitHub answers is in no error, log or span. **Do not hand-roll this with
  `GitHubClient.request`**: it follows the redirect, reads the body with no limit
  and leaves its HTTP spans on. The `HttpClient` must not be wrapped in
  `HttpClient.followRedirects`. In a test, use `TestArtifactServer`
  ([below](#testing-machinery)). Inside the run itself, use `Artifact` from
  `@effected/github-actions`.
- **`WorkflowDispatch`** — `dispatch(workflow, ref, inputs?)`,
  `dispatchWithRun(workflow, ref, inputs?)` → `Option<WorkflowDispatch.DispatchedRun>` (`None` on
  a 204 from an older api-version), `runStatus`,
  `cancelRun(runId)` → `"cancelled" | "alreadyCompleted"` (GitHub's 409 for a
  finished run is not a failure),
  `rerun(runId, { fromAttempt? })` → `"rerun" | "refused"` (a 409, a 422 or a
  403 that is not a rate limit is settled by one read of the run, so a re-run
  whose reply was lost still answers `"rerun"`; pass the `runAttempt` you last
  read as `fromAttempt` for the exact test; a rate limit or a 5xx fails
  retryably and is never `"refused"`). `WorkflowDispatch.WorkflowRunStatus` is
  `{ id, status, conclusion?, url, runAttempt?, triggeringActor? }`.
  `list`, `dispatchAndWait(workflow, ref, { inputs?, poll? })` with
  `WorkflowDispatch.PollOptions { interval?, timeout? }` (polls the reported run; the
  creation-time search is only the 204 fallback; a run not finished when
  `timeout` runs out, requests counted, fails `WorkflowDispatch.RunTimeoutError` and keeps
  running; the last check, one request, is made at that moment). `list` reports GitHub's state string
  **without interpreting it** — whether a disabled workflow "counts" is a
  server-side rule this package cannot test.
- **`Attestation` / `ArtifactMetadata`** — `upload(bundle: unknown)` →
  `Attestation.AttestationRecord { id, url }` and `listForSubject(sha256, { predicateType? })`.
  An `url` is on the GitHub the client's `baseUrl` names, and an answer with no
  id fails `kind: "decode"`, as does a listed entry with no `bundle_url` and no
  `id`. The listing is every page or a failure, and a 409 is a failure. The
  bundle crosses the seam **structurally**, so there is no `@effected/sbom` edge
  in either direction. The `createStorageRecord(ArtifactMetadata.StorageRecordInput)` method of `ArtifactMetadata`
  answers the raw bytes.
- **The configuration-write six** — `RepositorySecret` (`set`/`list`/`delete`
  over `RepositorySecret.SecretScope` = `actions | dependabot | codespaces`, plus the
  `*ForEnvironment` trio; values are `Redacted`), `RepositoryVariable` (same
  shape without a scope, plain strings), `Ruleset` (`upsert`/`list`/`delete`, plus `teamId`, and
  `roleId(name)` → an `Option` of the id, `none` for a role the organization lacks), `DeploymentEnvironment` (`upsert(name, config)` sends the
  open `config` as the `PUT`'s `data` body, and dies with a `RangeError` on an
  request option name, `owner`, `repo`, `environment_name` or `__proto__`),
  `RepositorySecurity` (three
  getter/setter pairs; a setter takes `{ enabled }`) and `CodeScanning` (`configure`, `languages`). A read
  that takes no argument is an `Effect` value, not a function: the `list` of
  `RepositoryVariable`, `Ruleset` and `DeploymentEnvironment`, the three
  `RepositorySecurity` getters and `CodeScanning.languages`, so
  `yield* rulesets.list`. `RepositorySecret.list(scope?)` is a function. Two rules
  that cost real damage: **filter rulesets on `source_type` before matching by
  name** — the list mixes organization-inherited rulesets with the repository's
  own, and matching by name alone let a repository-scoped upsert `PUT` the
  *organization's* ruleset; and **secret writes carry the sealed box, which is
  not optional** — both the concatenation order and the 24-byte nonce are fixed
  by libsodium, and getting either wrong produces a box GitHub accepts and
  cannot decrypt.
- **`TokenPermissions`** — a **pure class, not a service**:
  `TokenPermissions.fromGitHub(record)`, then `compare(required)` →
  `TokenPermissions.PermissionResult { missing, extra }`, `assertSufficient(required)` and
  `assertExact(required)`. Feed it the `permissions` of a `GitHubApp.InstallationToken`.
- **`GraphQL.makeDocument({ name, document, variables?, response, headers? })`** —
  the typed GraphQL unit, both types inferred from the one call.
  `client.graphql(document, variables)` encodes through `variables` and decodes
  through `response`. Declare every variable: a key the `variables` schema does
  not declare is not sent, and a value it refuses fails `kind: "refused"`. Leave
  `variables` out for a document that takes none, and call it with `{}`. The
  variables travel inside a `{ query, variables }` body, so a variable named
  `baseUrl`, `headers` or `query` stays a variable (octokit's own `graphql`
  method would read those names as request options or refuse them).

## Testing machinery

Every service ships `makeTest(overrides?)` and `layerTest(overrides?)`: an
unstubbed member **dies when run, naming itself**, because a fabricated
response — an empty list, a made-up sha — would leak into the code under test
as fact. Calling the member only builds the `Effect` (or `Stream`); the defect
sits in that effect's `Exit`, so a test runs it and asserts on the Exit
(`Cause.hasDies`), never with `assert.throws`. The message names the double,
the member and the remedy — `` `<Double>.makeTest: <member>() was called but
not stubbed — pass a `<member>` override.` `` — and a value member
(`settings` of `GitHubRepository`, `list` of `WorkflowDispatch`) is the dying effect
itself, reading `<member> was read but not stubbed`, so the double still
builds without it. The
one recorded-response double is **`GitHubFixtures.layer(fixtures)`**, from
`@effected/github/testing`, which
builds a `PageSource` over the recorded arrays and hands it to the same
`paginate` engine the live client uses, so `perPage` and `maxPages` cannot
behave differently in a test than in production. `fixtures.unstubbed` chooses
`"die" | "fail" | "empty"` for a route or a `graphql` document with no fixture;
`fixtures.requested` is appended to as the run
proceeds, so a suite can assert which routes were walked and at what page size,
and which GraphQL variables went out, as the document's schema encodes them.
A recorded `GitHubError.GitHubError` **is** the failure; so is
`GitHubFixtures.makeRawFailure({ status, headers?, body? })`, a branded raw response
classified at call time by the real classifier (against `Clock`), which is the
better choice when the test is about what GitHub actually answers. Under `graphql`
the failure is a recorded `GraphQL.GitHubGraphQLError`; a `GitHubError.GitHubError` or a raw failure there is refused: the call dies, naming the document.
`GitHubFixtures.GitHubFixtures` is a memberless class (private constructor)
merged with the same-named interface that types the fixtures table: write one
as an object literal.

`GitHubFixtures.layer` and `makeTest` clients have no download, so
`WorkflowArtifact.download` dies over them. To run it for real, provide
**`TestArtifactServer.make({ artifacts, baseUrl? })`**'s `layer` (also from `@effected/github/testing`) as the
`HttpClient` under `GitHubClient.layerFromToken`. `artifacts` maps an id to its
answers in order, the last one repeated: `{ bytes, declareLength? }`,
`{ storage: 503 }` for a refusal by the storage host, or
`{ api: 410, headers?, message? }` for one by GitHub. `requests` lists each
request's `host`, `artifactId`, `url` and `headers`: assert that no `storage`
one has `authorization`. The default retry policy waits on the `Clock`.

`TestArtifactServer.TestArtifactServer` and `GitHubFixtures.RawFailure` are
classes only `@effected/github/testing` names. When you emit declarations, an
export whose inferred type holds one of them, and that comes through another of
your files (`export const server = makeServer()`, with `makeServer` declared
elsewhere), fails with `TS2883`: annotate it, with the namespace imported from
that entry (`const server: TestArtifactServer.TestArtifactServer = ...`). A file
that calls `TestArtifactServer.make` or `GitHubFixtures.makeRawFailure` itself
needs nothing.

## Issue references

GitHub's issue-reference grammar as pure functions, in `IssueReferences`: the nine closing keywords,
the three separate reference keywords, and **three dialects** for reading them
out of commit messages, PR bodies and generated trailer blocks. Strings in,
values out: no client, no layer, no `Effect` to run, and nothing but `effect`
in the bundle of a consumer that imports only these. **Reach for this before
hand-rolling a regex**: a hand-rolled copy reports links GitHub never made.

### The three dialects

Route by producer:

| Dialect | Function | Shape | Colon | Offsets |
| --- | --- | --- | --- | --- |
| Inline-in-prose | `harvest`, `harvestLists` | `fixes #12 and closes #13` inside running text | **rejected** | yes |
| Bare-line | `parseBareLine` | the whole trimmed line is the reference: `Closes: #12` | optional | no |
| Closing-list | `parseReferenceList`, `parseClosingList` | one whole line naming several: `Closes #247, #248 and #251` | optional | no |

**One regex for all three is the tempting simplification and it fails invisibly.** Accepting the colon inline harvests references GitHub will *not* link, so a pipeline reports an issue closing that merging leaves open.

### Which function

| Reach for | When |
| --- | --- |
| `collectReferenceLists(text)` | **the default for a whole commit body or PR description** — the trailer/prose interleave, done right |
| `harvest(text)` | inline prose, one issue per hit, with offsets for highlighting or rewriting |
| `harvestLists(text)` | inline prose where one keyword names several issues; hits carry `start`/`end` |
| `parseBareLine(line)` / `parseBareLines(text)` | a generated region where each line *is* one reference |
| `parseReferenceList(line)` / `parseReferenceLists(text)` | a whole line naming several issues, closing **or** `Refs:` |
| `parseClosingList(line)` / `parseClosingLists(text)` | the same, filtered to closing keywords only |
| `keywordFamily(keyword)` | collapse twelve spellings to `"close" \| "fix" \| "resolve" \| "ref"` |
| `closingKeywords` / `referenceKeywords` | the canonical sets themselves |

### The functions

- **`closingKeywords`** — the canonical nine, lowercase: `close`, `closes`, `closed`, `fix`, `fixes`, `fixed`, `resolve`, `resolves`, `resolved`. `ClosingKeyword` is the derived union. **`referenceKeywords`** (`ref`, `refs`, `references`) is a **separate, non-closing** set with its own `ReferenceKeyword` type. Never merge them: a `Refs:` line links without closing, and treating it as closing over-reports.
- **`harvest(text)`** → `ReadonlyArray<IssueReference>` — every inline reference in document order. `IssueReference` is `{ issueNumber, keyword: ClosingKeyword, start, end }`. Closing keywords only; **no colon** accepted; whitespace between keyword and `#` is mandatory. Reads only the *first* issue of a multi-issue inline list — use `harvestLists` for that shape.
- **`harvestLists(text)`** → `ReadonlyArray<HarvestedReferenceList>` — the list grammar worn inline. `HarvestedReferenceList` extends `ReferenceList` with `start`/`end`. Both keyword sets, `closing` reported by set membership; word boundaries hold on both sides (`recloses #1` does not match); the keyword→first-item gap accepts **any** whitespace including newlines, while list continuation accepts `[ \t]` only, so a list can never cross a line. A list ends at its last valid item: `closes #1 and fixes #2` yields `closes: [1]` then `fixes: [2]`.
- **`parseReferenceList(line)`** → `Option<ReferenceList>` — the whole-line dialect, both keyword sets. `ReferenceList` is `{ keyword, closing: boolean, issueNumbers }`. Colon-tolerant; separators are `,`, ` and `, or the Oxford `, and`; whitespace is `[ \t]` only. Trailing prose **rejects the whole line** rather than yielding a partial reading. **`parseClosingList(line)`** → `Option<ClosingList>` is the closing-only *view* of the same engine (a `Refs:` line gives `Option.none()` here, `closing: false` there), not a second parser.
- **`parseBareLine(line)`** → `Option<BareLineReference>` — `{ issueNumber, keyword: ClosingKeyword }`, no offsets by design: the line *is* the reference, so an offset would restate a constant. Colon optional.
- **`parseBareLines`, `parseReferenceLists`, `parseClosingLists`** — apply the matching single-line parser across a whole text, one result per matching line, in document order. **No line numbers**, deliberately.
- **`collectReferenceLists(text)`** → `ReadonlyArray<ReferenceList>` — the composition consumers otherwise hand-roll. Per line: whole-line `parseReferenceList` first (colon-tolerant), and only a line it rejects is harvested inline. That ordering is the **once-per-posture guarantee** — reversing the two probes double-counts a colon-less trailer line. No offsets; use `harvestLists` directly if you need spans.
- **`keywordFamily(keyword)`** → `IssueReferences.KeywordFamily` — a total `Record` lookup over all twelve keywords, never a `startsWith`, so a new keyword without a family entry is a compile error rather than a silent miscategorization.

```ts
import { IssueReferences } from "@effected/github";

const body = "Rework the parser.\n\nCloses #247, #248 and #251\nRefs: #12";
for (const list of IssueReferences.collectReferenceLists(body)) {
  console.log(list.keyword, IssueReferences.keywordFamily(list.keyword), list.closing, list.issueNumbers);
}
// closes close true [247, 248, 251]
// refs   ref   false [12]
```

### Grammar gotchas

- **`#` is mandatory in every dialect.** `closes: 123` is rejected — GitHub will not link it, and the hand-rolled copy that accepted it reported links GitHub never made.
- **Duplicates are preserved.** Whether `#12, #12` means one issue or two is the caller's business; collapsing them destroys evidence a caller may be linting for.
- **The unsafe-integer asymmetry is deliberate.** Past `Number.MAX_SAFE_INTEGER`, inline prose **skips that one match**; a list candidate or a whole line is **rejected entirely** — a skipped number claims nothing, a list claims a set. Never "fix" them into agreement.
- **The inline `and` separator is lowercase-only.** `closes #1 AND #2` harvests only `#1`. Loosening it is a grammar change, not a local fix.
- **The list functions use no regular expression**: one left-to-right character scan, linear by construction. **No input is truncated** in any dialect, so do not add a length cap "for safety".
- **Out of scope on purpose:** cross-repo (`owner/repo#N`) and full-URL references, and issue-*state* classification — state is not grammar. To ask GitHub about an issue, use `GitHubIssue`.

## Gotchas

- **Never add an import from `GitHubClient.ts` to `GitHubApp.ts`.** A
  reachability suite asserts `GitHubClient` does not reach
  `@effected/jwt` while `GitHubApp` does; what one module holds is linked
  together, which is why `layerClient` lives in `GitHubApp`. The same suite pins
  the sealed-box primitives to `RepositorySecret` alone, and asserts every module in
  `src/` is re-exported from `src/index.ts`.
- **Layers wrap the factory in an arrow** — in the package's own source,
  `Layer.effect(CheckRun, Effect.map(GitHubClient, (client) => make(client)))`. Passing `make` directly
  throws `Cannot access 'make' before initialization` at import time while
  typechecking clean.
- **There is no repository-settings service.** The endpoint belongs to
  `GitHubRepository`, and `GitHubRepository.Settings` is the type it reads.
- **A normalizer must pass its own declared parameter type through untouched.**
  `updateSettings` accepts both a bare `"enabled"` in `security_and_analysis`
  and GitHub's own `{ status: "enabled" }`; the first version silently discarded
  the typed form while the request still returned 200.
