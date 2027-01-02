---
type: Module
title: "@effected/github"
description: The kit's typed GitHub REST and GraphQL API layer, owning its REST transport over the application's HttpClient.
status: stable
x-okfit-kind: package
resource: ../../packages/github
tags: [bundle, architecture]
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T15:48:01Z
x-okfit-integrity:
  generated:
    body: 18a0166a3f456adc
---

# @effected/github

`@effected/github` is the kit's typed GitHub API layer: one client over
GitHub's REST and GraphQL endpoints, plus the resource services that turn raw
endpoints into domain operations. It owns its REST transport — route
expansion, the request call and the `Link`-header walk, over the
application's `HttpClient` — so that
[`@effected/github-actions`](github-actions.md) and the consumer repositories
never take an octokit edge themselves, and no `@octokit/*` runtime module ships
at all.

Three properties define the package:

1. **Nothing is `unknown`.** `@octokit/types` ships a complete, generated, types-only
   description of every GitHub endpoint. `client.request("GET
   /repos/{owner}/{repo}", { owner, repo })` types both the parameters and the
   returned data from the route literal alone — see
   [the REST client interface](../interfaces/github-rest-client.md).
2. **A light consumer cannot reach a heavy engine.** The client, the repo
   coordinate and most resource services import only the package's own
   transport; the JWT signer and the sealed-box primitives are each confined
   to one module. See [Bundle reachability](#bundle-reachability).
3. **Errors are sized to what consumers read**: a reason string, an operation
   name, a structural `kind` and, when GitHub sent one, a status — see
   [errors and retry](../interfaces/github-errors-and-retry.md).

Scope is closed by the consumer repositories, not by GitHub's API. An endpoint
earns a resource method when a consumer needs it typed; everything else is
reachable through the typed request surface without a cast, so "not modelled"
never means "not usable".

The contract lives in five child interfaces:

- [The typed REST surface](../interfaces/github-rest-client.md) — the
  route-is-the-key mechanism, the client shape, the escape hatch for routes
  outside the generated map, and the pagination model.
- [Errors and resilience](../interfaces/github-errors-and-retry.md) — one
  classification step, the structural `kind`, and the single retry policy
  driven by GitHub's own headers.
- [App authentication](../interfaces/github-app-auth.md) — the JWT engine,
  the token lifecycle, and the seam `@effected/github-actions` builds its
  bridge on.
- [The resource services](../interfaces/github-resources.md) — what each
  resource owns: upserts, say-once semantics, projections, the
  configuration-write half, the check-run bracket and its guarded update,
  byte budgeting, the permission comparator, and attestation metadata.
- [What GitHub does to a completed check run](../measurements/check-run-update-on-completed-run.md)
  — the 2026-12-15 probe: a status sent to a completed run is ignored while
  an output or conclusion is still applied; and the 2026-12-18 observation
  that a status landing a second after the completion reopened the run.
- [GraphQL](../interfaces/github-graphql.md) — typed documents and which of
  them this package owns.

See also [why `github` owns its REST transport](../decisions/github-owns-its-rest-transport.md), which superseded [owning the octokit runtime](../decisions/github-owns-octokit-runtime.md).

## Dependencies and IO

It owns GitHub's REST transport and semantics, which is the whole reason the package exists:
interpreting GitHub's API is a concern that should exist once, typed, in a
package named for it.

| Dependency | Why |
| --- | --- |
| `@octokit/types` | the generated endpoint map; ships no JavaScript — types only. The only `@octokit/*` dependency |
| `@effected/jwt` (`workspace:^`) | signs the App JWT on core `effect/jose` (the `Signature` service, required in `R` by the App layers); kept as the edge because it accepts PKCS#1 and escaped-newline PEMs, which core's `Jwk.importPkcs8` does not — see [`jwt`](jwt.md) |
| `@effected/semver` (`workspace:^`) | semver-aware tag selection; it brings no external dependency, so the edge is free |
| `@effected/http` (`workspace:^`) | `HttpMetrics` and `HttpTracing`, the outbound HTTP family's recording and the propagation-off client the transport in `src/internal/http.ts` is built from — see [`http`](http.md); with an `effect` peer only and no `node:` import |
| `@effected/crypto` (`workspace:^`) | `HttpRedaction`, which the kept-cause scrubber (`internal/scrub.ts`) builds on: `errorFromThrowable` (published by `GraphQL`) keeps a credential-free copy of a GraphQL failure — see [`crypto`](crypto.md); with an `effect` peer only and no IO. It pulls core's `effect/http` modules onto the error path |
| `@effected/telemetry` (`workspace:^`) | `SpanSeal.seal`, which ends each span without the operation's success value; pure, with an `effect` peer only |

**`@octokit/core`, `@octokit/endpoint` and `@octokit/plugin-paginate-rest` are
`devDependencies`, never runtime imports.** Route expansion
(`src/internal/endpoint.ts`) is a port of `@octokit/endpoint` 11, pinned by
`__test__/endpoint.test.ts` against the real one over every route literal in
`src/`; the request call and the `Link`-header walk are `src/internal/transport.ts`;
the paginating-route map (`src/internal/paginatingRoutes.ts`) is generated from
`@octokit/openapi-types` by `lib/scripts/generate-paginating-routes.ts`
and checked for drift by `__test__/paginatingRoutes.test.ts`, with the paginate
plugin's own map as its oracle: the plugin can trail the description, so the
test names the routes only one of them has. Re-run the
generator (`pnpm exec tsx lib/scripts/generate-paginating-routes.ts` in the
package) after bumping `@octokit/openapi-types`, which moves together with
`@octokit/types`.

**The sealed box has no third-party dependency, and `node:crypto` is not an
alternative.** A sealed box is `crypto_box` under an ephemeral keypair with a
nonce derived as `blake2b(ephemeral_pk ‖ recipient_pk, 24)`
(`packages/github/src/internal/crypto.ts`); Node ships neither X25519
`crypto_box` nor blake2b. The primitives are in-house copies of audited `@noble`
code (`xsalsa20poly1305.ts`, `blake2b.ts`, `x25519.ts` beside `crypto.ts`), each
with a provenance header, confined to `RepositorySecret`; `tweetnacl`,
`blakejs` and `libsodium-wrappers` are `devDependencies` used as test oracles only, libsodium the authority. The ephemeral secret
comes from `globalThis.crypto.getRandomValues`. See [the primitives are
copied](../decisions/sealed-box-primitives-copied.md); a second consumer outside
this package is its revisit trigger. Treat a third-party crypto dependency added
here as a fresh decision.

`@octokit/rest` and `@octokit/auth-app` are deliberately absent and must not
be reintroduced. `@octokit/rest` bundles a request-log plugin this package
would immediately silence, plus megabytes of generated types duplicating
`@octokit/types`. `@octokit/auth-app` re-exports an OAuth user-auth factory,
making hundreds of kilobytes of OAuth app, user and device-flow machinery
reachable from a package that only ever mints installation tokens; what is
actually needed — an RS256-signed App JWT plus one typed token-endpoint
route — comes from the kit's own [`@effected/jwt`](jwt.md), a thin layer over
core `effect/jose` that runs on workerd as well as Node.

## Bundle reachability

The tree-shakability invariant is measured:

| A consumer that imports… | links | does **not** link |
| --- | --- | --- |
| the client, the repo coordinate, the route vocabulary, any resource service but `RepositorySecret` | the package's own transport, `@effected/http`, `@effected/crypto`, `@effected/telemetry` and `effect` — no `@octokit/*` module | the JWT signer, the sealed-box primitives, all octokit |
| the App service or any of its client layers | the above plus the JWT signer | the sealed-box primitives |
| the Actions OIDC verifier (`ActionsOidc`) | `@effected/jwt` and `@effected/telemetry`, nothing else | the REST transport, the sealed-box primitives |
| the installation token store seam (`InstallationTokenStore`) | nothing but `effect` | the JWT signer, the REST transport |
| the OAuth user flow (`GitHubUserAuth`) | `effect` (with `effect/http` and `effect/encoding`) `@effected/crypto` (for `HttpRedaction`), `@effected/http` and `@effected/telemetry` | the REST transport, the JWT signer, the sealed-box primitives |
| `RepositorySecret` | the above plus the in-house sealed-box primitives (no package) | the JWT signer |
| the [issue-reference grammar](#issue-references) | nothing but `effect` | everything else in the package |
| the pure classes | nothing but `effect`, `effect/http/Headers` included (the GraphQL error class also reaches `@effected/crypto`, and the repo reference `@effected/telemetry`) | the REST transport |

Measured as a one-import rolldown bundle of `GitHubClient.layerFromToken`
(2026-12-14): 938,715 B with octokit's runtime (8 `@octokit/*` modules,
27,180 B, plus 7 transitive modules, about 26.8 kB: `before-after-hook`,
`content-type`, `json-with-bigint`, `universal-user-agent`), and 891,567 B
after the transport replaced it, with no `@octokit/*` module; the package's
own share grew from 16 modules / 81,563 B to 17 / 89,905 B. `effect` is
about 782 kB of either.

Three mechanisms carry it:

1. **Module-per-layer-variant.** The token and config client layers live in
   `GitHubClient.ts`, which imports only the package's own transport; the
   App-authenticated client layer lives in `GitHubApp.ts`, the only module
   importing the JWT signer.
2. **No namespace object literal, anywhere** — see
   [no barrel re-exports](../conventions/no-barrel-re-exports.md). The entry
   point is one `export * as X` line per module
   ([the module shape](../conventions/module-shape.md)), which a bundler
   follows member by member, so referencing one member never retains every
   member's whole module graph.
3. **The pure surface is genuinely pure.** The permission comparator, bot
   identity, page options, the merge method and the retry policy are values
   in modules of their own importing nothing but `effect` (the repo reference
   also `@effected/telemetry`). The comment marker and the check-run output
   budgeter are pure classes declared in their service modules, which do reach
   the client. The [issue-reference grammar](#issue-references) is plain functions in one
   that does the same. A bundle of one grammar function is at most 2.4 kB and
   holds no code of the client.[^grammar-bundle]

This invariant gets a test rather than a promise:
`packages/github/__test__/reachability.test.ts` walks the runtime import
graph of `src` statically (type-only imports skipped, since they are erased),
asserting the token-only client does not reach the JWT signer and that the
App module does, that `GitHubUserAuth` reaches exactly `effect`,
`effect/encoding`, `effect/http`, `@effected/crypto`, `@effected/http` and
`@effected/telemetry`, that `ActionsOidc`
reaches `@effected/jwt` but not the REST transport, that `InstallationTokenStore` reaches nothing but `effect` (neither
the signer nor the App module), and that `RepositorySecret` reaches the
sealed-box primitives while no other resource service does, and that no `src/`
module imports an `@octokit/*` package at runtime (the three runtime packages
are devDependencies only). Each "does not reach"
assertion has a positive control beside it. It constrains the import graph, not the
resolver graph: the claim is "no edge exists, so a tree-shaking bundler can
drop it," not "it is absent from any particular consumer's bundle."

## Module topology

Module-per-concept, no barrels: `src/index.ts` is one `export * as X` line
per module, and each module is also a subpath of its own name, such as
`@effected/github/GitHubClient`. The test clients are in `src/testing/`,
published by `@effected/github/testing` alone. `src/` holds
the route vocabulary and the client, the App module, the repo coordinate,
the retry policy, GraphQL, one module per resource service, the issue-reference
grammar, and the pure permission comparator; `src/internal/` holds the route expansion (`endpoint.ts`), the
REST transport (`transport.ts`), the generated paginating-route map, the
pagination engine, the crypto leaf, the id funnel and header parsing.

What the internals construct is declared there too, and the module that
publishes it re-exports it by name, so the class a caller matches on is the one
the transport builds: `GitHubError` and its schemas (`githubError.ts`),
`GitHubGraphQLError` with `ErrorEntry` (`graphqlError.ts`), published by `GraphQL`,
`RateLimitSnapshot` (`rateLimitSnapshot.ts`), published by `GitHubClient`, and
`CommitFile` with `FileStatus` (`commitFile.ts`), published by `GitHubCommit`.
`clientShape.ts` builds the live client for both `GitHubClient` and `GitHubApp`,
and `clientDouble.ts` puts the live client's refusals in front of every double.
`packages/github/__test__/internalDeclarations.test.ts` pins the identities.

`RetryPolicy`, `PageOptions` and `BotIdentity` are values a consumer builds
without a client, so each has a module of its own that reaches `effect` and no
sibling. `Rest.ts` is then types alone. `RepositoryPatch` builds the body of a
settings write and must not import `GitHubRepository`, which names its type: the
record of GraphQL-only settings both need is `internal/graphqlOnlySettings.ts`.

Repository settings and topics live on `GitHubRepository`, not in a service
of their own, because the endpoint a settings service would want is one
`GitHubRepository` already owns — module-per-*concept* deciding it, not a
size judgement. A candidate settings module once collided with the
`RepositorySettings` type alias the entry point then exported (`GitHubRepository.Settings`), silently,
because `tsc`, the bundler and API Extractor all accept a name collision when
a valid export by that name already exists.
`packages/github/__test__/reachability.test.ts` now asserts every module in
`src/` is re-exported from the entry point, which is the only check that
could have caught it, since nearly every per-module test file imports its
module path directly rather than through the entry point.

`MergeMethod` and `MergeMethod.FromGitHub` live in a module of their own,
`src/MergeMethod.ts`, importing only `effect`, so `Ruleset` (whose
merge-queue and pull-request rules carry a merge method) reaches them
without importing the `PullRequest` service.

`GitHubRepository.setTopics` returns the topic set GitHub stored rather than
the names it was given, because GitHub lowercases every topic: a caller that
records what it sent sees drift on the next read.

`GitHubRepository.visibility` answers `"public"`, `"private"` or
`"internal"` (`GitHubRepository.Visibility`) from the repository payload, and fails
closed: `"public"` only when `visibility` is `"public"` and `private` is
`false`, `"private"` for a payload with no `visibility` only when `private`
is `true`, and `kind: "decode"` for every other 200 (a null body, a missing
field, an unknown value, the two fields contradicting each other). A
repository that is missing or that the token cannot see is `kind: "notFound"`,
because GitHub answers both with 404.

`ChangelogInfo` replaces `@changesets/get-github-info` for changelog lines.
`commit(sha)` and `pullRequest(n)` return `Option`s of the author login, the
associated pull request or commit, and the formatted links. Their query text
and link strings match `get-github-info` 1.0.1, except that the commit fragment
also asks for `pageInfo { hasNextPage }`. Lookups made
concurrently are batched into one aliased GraphQL query per repository, up to
50 at a time, through a `RequestResolver`; calls made one after another are
not batched, and nothing is cached. The token and host come from
`GitHubClient` (on GitHub Enterprise Server, through its `baseUrl`) and the
repository from `Repo`; it never reads `process.env`. It departs from upstream
on purpose in four places:

- a missing pull request answers `None`, and the batch is sent again without
  it, where upstream fails the whole batch;
- a sha naming a tree or a blob answers `None`;
- a missing repository fails with kind `notFound`;
- the earliest-merged pull request of a commit is picked among all of them,
  where upstream looks at the first 50. Past 50, one more query per page is sent
  for that commit, for up to four commits of a batch at once
  (`internal/graphqlConcurrency.ts`, which `PullRequest` shares).

Each lookup of a batch is completed with its own exit, so a follow-up page that
fails, or one commit's answer that does not decode, fails that lookup alone. A
failure of the batch's own query still fails every lookup in it.

`GitCommit.createCommit` and `commitFiles` return a `CreatedCommit` carrying the
sha and the `htmlUrl` GitHub replied with, so the host is right on GitHub
Enterprise Server. A reply with no `html_url` fails with a `GitHubError` of kind
`decode` naming the commit already created; for `commitFiles` the branch has
moved onto it by then, and the TSDoc says so, since a caller that commits again
would write the change twice. `CheckRun.complete` and `update` answer the
decoded `CheckRunRef` on the same terms: a reply that cannot be read fails
`decode` after the write has landed. The concluding write of `withCheckRun`
does not read the reply.

A service read that takes no argument is an `Effect` the shape holds, never a
function. The three `RepositorySecurity` setters take `{ enabled }`.
`GitHubIssue.label(name)` reads one label as an `Option`, `none` when the
repository has none of that name. The `retry` option of the client and of the
App layers takes a `RetryPolicy`, and `RetryPolicy.none` turns retries off.
Most option bags are named, exported types; a bag of one optional field, such as
the `{ page }` of `GitHubRelease.listAssets`, stays inline. Every merge method is
the `MergeMethod` type.

`GitHubRepository.applySettings` sends a REST key only when it is in
`src/internal/repositoryRestSettingKeys.ts`, a committed file generated by
`lib/scripts/generate-rest-setting-keys.ts` from `@octokit/openapi-types`
(a devDependency, with `oxc-parser`). Any other key that is not GraphQL-only
is reported in `AppliedSettings.ignored` and never sent, because the REST
`PATCH` ignores unknown fields and answers 200. The file also carries
`REMOVED_BY_PINNED_VERSION`, keys the description still declares mapped to
the api-version that removed them; `applySettings` ignores such a key only
when `client.apiVersion` is at or past that version. `{ unknownKeys: "send" }`
forwards an undescribed key instead and reports it in
`AppliedSettings.unverified`; a removed key stays ignored. A
request-option name (`baseUrl`, `url`, `headers`, `request`, `mediaType`,
`method`, `data`), the route's `owner` / `repo` and `__proto__` are never
sent under either mode: both write paths send the settings as the
`data` body, so no key in them is read as a request option (the
confinement and its source citations are in the REST client interface). The typed escape
hatch for the same need is `RepositoryPatch.makeUnsafe(draft, { extra })` — see
[the REST client interface](../interfaces/github-rest-client.md).
`DeploymentEnvironment.upsert`'s open `config` rides the same way, as the
`PUT`'s `data` body, and dies with a `RangeError` on a reserved name; GraphQL
calls send `POST /graphql` with `data: { query, variables }`, so a variable
named `baseUrl`, `headers`, `request`, `mediaType` or `operationName` is never
read as a request option (as octokit's own `graphql` method would). The audit of
every params-building call site behind both is in the REST client interface.
`GitHubRelease.uploadAsset` takes its upload host from the client's
configured base (`internal/uploads.ts`), never from the release's
`uploadUrl`, so a GitHub Enterprise Server client's token stays on that
server; the derivation is in the REST client interface too. The upload goes
through a private channel the built client carries (the App layers'
rotating client carries one too, delegating to its current inner client),
because the public raw
surface (`request`, `requestDecoded`, `paginate`, `paginateStream`) is
confined to the configured API host: it has no `baseUrl` extra, and it
refuses a reserved option, an absolute-URL route or a pagination `Link` on
another origin with a `refused` `GitHubError` and nothing sent
(`__test__/TokenConfinement.test.ts`).
`__test__/repositoryRestSettingKeys.test.ts` regenerates the file in memory
and fails on drift, including a header that names `DEFAULT_API_VERSION`;
re-run the generator (`pnpm --filter @effected/github exec tsx
lib/scripts/generate-rest-setting-keys.ts`) after bumping the octokit types
or the default version.

## Refusals, waits and long lists

- **A local refusal is `kind: "refused"` with no status.** `GitHubError` and
  `GitHubGraphQLError` both have the kind, neither retries it, and `rejected`
  is an answer from GitHub
  ([errors and retry](../interfaces/github-errors-and-retry.md)). On the
  GraphQL side it is a variable the document's schema refuses, or one JSON
  cannot hold.
- **`WorkflowDispatch.dispatchAndWait` is bounded by `poll.timeout` as a
  duration**, requests and their retries counted. It makes a last check when
  the time runs out, fails with `RunTimeoutError` when that check does not find
  the run finished, and refuses an `interval` or `timeout` that is not longer
  than zero before it dispatches.
- **`CheckRun.withCheckRun` holds an interrupt for at most ten seconds** while
  the create is unanswered, to learn the id of the run it has to conclude, and
  for at most 30 seconds while the conclusion is. Both
  of these are in [the resource services](../interfaces/github-resources.md).
- **A connection is read to its end.** `GitHubIssue.linkedIssues`,
  `isCrossReferencedBy` and `ChangelogInfo.commit` page past the first 50, and
  a walk that meets a cursor it has already asked for fails `decode`
  ([GraphQL](../interfaces/github-graphql.md)).
- **`retry-after` is read as seconds or as an HTTP date**
  ([errors and retry](../interfaces/github-errors-and-retry.md)).
- **An attestation's web address is on the configured host**:
  `https://github.com` for github.com, `https://<name>.ghe.com` for
  `https://api.<name>.ghe.com`, and otherwise the origin of the configured base
  URL (`webBaseUrlFor`, `src/internal/uploads.ts`). The `ghe.com` form has not
  been tried against a live server.
- **A failure with no usable answer is `kind: "transport"`.** Its cause is a
  credential-free `GitHubTransportError`, or a `PageUrlError` when the next
  page's URL could not be built. Neither class is exported.

## The OAuth user flow

`GitHubUserAuth` (`packages/github/src/GitHubUserAuth.ts`) is the OAuth web
flow an app uses to act as a user: `exchange` (code plus PKCE verifier),
`refresh` and `revokeGrant`. None of the three fit `GitHubClient`: the token
endpoint is on the web host (`https://github.com/login/oauth/access_token`),
and the grant revoke (`DELETE /applications/{client_id}/grant`) authenticates
as the OAuth client with HTTP Basic. So the service sends through the
application's `HttpClient` directly (`GitHubUserAuth.layer` requires it in
`R`), with both URLs overridable for GitHub Enterprise Server, and its module
imports no REST transport. It takes the default api-version from
`src/internal/apiVersion.ts`, an import-free module `GitHubClient` reads too,
which is what lets it share the constant without linking the REST transport.

The module is a pure core under a thin IO shell. `classifyTokenReply`,
`classifyRevokeReply` and `toTokens` decide every outcome from a status and a
body; `send` is the only code that touches the client. The classification order
is load-bearing: a 5xx, 429 or 408 is temporary whatever its body says; an
`error` body is a refusal whatever the status says, because GitHub refuses a
code or refresh token with HTTP 200; a 403 whose REST `message` names a rate
limit (matched case-insensitively on "rate limit", or on "abuse detection",
GitHub's older secondary-limit wording) is temporary, because
GitHub's primary REST rate limit answers 403 and its secondary limits answer
403 or 429, and `send` keeps no headers to read `x-ratelimit-remaining` from;
any other non-success status with no `error` is a refusal of the app's
request; only then is a success read as tokens. Both `classifyTokenReply`
and `classifyRevokeReply` apply the 403 rule, and only to a 403: a 401, 404 or
422 whose message mentions a rate limit keeps its own classification. The
match follows GitHub's English wording, so a reworded body falls back to the
plain 403 refusal.

These classifiers are the one recorded exception to the package rule that
status codes are classified only through `GitHubError`'s shared `classify`.
The OAuth user flow's contract is a final/temporary split with a `remedy`,
not `GitHubError`'s `kind`, and its token endpoint refuses with HTTP 200, so
`classify` cannot express it. Do not route these replies through `classify`.

Failures are two errors, and the split is the reason the service exists.
`GitHubUserAuthTemporaryError` (`network`, `timeout`, `status`, `malformed`) is
not a refusal of the grant: retry, keep the tokens. A refresh is the caveat:
GitHub refresh tokens are single-use and rotate on success, so a refresh that
GitHub processed but whose reply was lost or rejected (a 2xx `malformed`, or
a `network` or `timeout` after the request arrived) has already spent the
refresh token, and its retry answers `bad_refresh_token` (`reconnect`). `GitHubUserAuthFinalError` keeps
GitHub's `error` code and description and carries a `remedy`:
`"reconnect"` for a dead code, refresh token or grant (`bad_refresh_token`,
`bad_verification_code`, `expired_token`, a 422 on revoke), and
`"reconfigure"` for the app's own mistakes (`incorrect_client_credentials`,
`redirect_uri_mismatch`, an unrecognised code, a 401/403/404 on revoke other
than a rate-limited 403). The
`remedy` field is what keeps a final failure from signing every user out:
silk-app's hand-rolled flow, which this replaces, already refused to treat
`incorrect_client_credentials` as a dead grant for exactly that reason, and a
handler wiping tokens on the tag alone would reintroduce it.

Tokens are absolute instants against `Clock`, like `InstallationToken`, in a
two-variant union discriminated by `expiry`: `GitHubUserAuth.ExpiringTokens` and
`GitHubUserAuth.NonExpiringTokens` (an app with token expiry turned off). An expiring
reply missing any of its three expiring fields is `malformed` rather than a
non-expiring token, and `refresh` treats a non-expiring answer as `malformed`
too, since it leaves the caller unable to refresh again.

No credential reaches an error. Every description and every kept cause goes
through a scrub that replaces the call's own client secret, code, verifier,
tokens and Basic credential, then any GitHub-prefixed token shape (`ghu_`,
`ghr_`, `github_pat_`, …), then `HttpRedaction.text`. The cause of a network
failure is a fresh `GitHubTransportError` carrying only the client error's reason
tag and a fixed message, never the `HttpClientError` itself, because that
error holds the request, Basic credential and body included. Token-reply
decoding uses `Schema.decodeUnknownOption` and drops the failure, since a
`SchemaError` over a token reply would carry the token. The timeout (ten
seconds by default) covers the request and the whole body, interrupts the
attempt so core aborts the request, and fails as `kind: "timeout"`. The
package's client reads the body inside the counted attempt and `text`
returns that cached read, so one interrupt covers headers and body alike;
the `hangingFetch("body")` metrics test pins it.

## The api-version pin

Every request carries `x-github-api-version`, set by the transport's
`exchange` in `src/internal/transport.ts` from
`GitHubClient.Options.apiVersion` / `GitHubApp.Options.apiVersion` (default
`2026-03-10`). It fills the header only when the call did not set one, and no
resource in the package sets its own. Without it GitHub serves its oldest
calendar version.
The option must match `YYYY-MM-DD`; anything else dies at client (or
`GitHubApp` layer) construction with a defect naming the option. The
resolved version is `GitHubClient.Shape.apiVersion`, a plain string member, so
resources can shape a request for the version it goes out under; calendar
versions compare lexically as strings.

The version change removed `merge_commit_sha` from REST pull request
objects. `PullRequest` fills `PullRequest.Info.mergeCommitSha` from GraphQL
`mergeCommit.oid` (verified live: the oid equals the old REST value on a
merged pull request and is null on an unmerged one), but only when asked:
`get`, `update`, `list` and `listAssociatedWithCommit` fill it with
`mergeCommits: true` and carry `GitHubGraphQLError` only then, by overload;
`upsert` never does. A list fills in `nodes(ids:)` batches of 100 run four at
a time and joined positionally. `WorkflowDispatch.dispatchWithRun` sends
`return_run_details: true` only for a client pinned before `2026-03-10`,
which removed the flag, and `use_squash_pr_title_as_default` is ignored by
`applySettings` from that version on.

## The repo coordinate

Every resource method takes `Repo` in its `R` and no method takes owner and
repo arguments (`packages/github/src/Repo.ts`), which is what makes a
resource call a single expression and what makes a scoped override work:

```ts
yield* Effect.forEach(targets, (target) => syncOneRepo.pipe(Repo.provide(target)), { concurrency: 4 });
```

**Resolving `Repo` per call rather than once at layer construction is
load-bearing.** If a resource resolved both the client and the repository at
construction, a scoped override would silently do nothing, because the
resource would already hold the repository it was built with. The client
stays resolved at construction; the coordinate is read per call. The general
rule this refines: resolve a dependency once when it is stable, per call
when varying it is the point.

**The scope of a method follows the API, never the consumer's call
pattern.** An org-scoped route still sources its org from `Repo.owner` when
the org *is* the repository's owner; only a method needing an org that is
not the repository's owner takes an explicit argument. `Repo` is also a
deliberate exception to "no non-effectful members on a service shape": its
entire shape is one immutable value class, `Layer.succeed` is the correct
double for it, and the exception holds only while the shape is entirely one
value with no methods.

## Actions decoupling

Three places where GitHub-Actions-runtime knowledge could leak into this
layer, and what keeps it out instead:

| Leak avoided | Replacement |
| --- | --- |
| rerouting a client request log into a workflow command | the client logs only its own retries, with `Effect.logDebug`; `@effected/github-actions` maps Effect logs onto workflow commands through a `Logger` |
| reading the repository slug from the environment | [the repo coordinate](#the-repo-coordinate), with the env-driven layer variant named for what it does |
| reading the token from the environment | the config-provider client layer, over a redacted config |

There is no token masking here (that is an Actions output command), no state
persistence (an installation token is merely encodable so
`@effected/github-actions` can persist it), and no workflow-command import of
any kind. This package reads no environment variable except through a
`Config` in a layer variant named for being env-driven, and is otherwise
runnable anywhere.

## Shared vocabulary

- **One canonical semver model.** `@effected/semver` brings no external dependency, so the
  edge is free, and returning a real semver value is what lets a consumer
  compare tags without re-parsing.
- **The repo reference, pull-request info, installation tokens, check-run
  output and release data are canonical here**, and
  `@effected/github-actions` consumes rather than duplicates them.
- **A digest is a small deliberate duplication.** An attestation subject
  digest and a lockfile integrity hash are different concepts wearing
  similar clothes, and taking a dependency edge across a seam to share a
  branded string is not worth it; this package declares its own.
- **The release-tag format authority stays in `@effected/workspaces`.** This
  package's tag-name-to-version extraction is a parsing convention, not the
  tag-format authority.

## Issue references

`src/IssueReferences.ts` is GitHub's issue-reference grammar as pure
functions: the nine closing keywords, a separate non-closing reference set,
and three dialects that read them. Strings in, values out, with no service,
no layer and no `R`. It was a package of its own until
[the merge](../decisions/issue-references-in-github.md).

The module imports nothing but `effect`, and no other module of `src/` but
the index imports it. `packages/github/__test__/reachability.test.ts` holds
both, and that the index exports every name of the grammar. The inline and
bare-line dialects are one regular expression each; the list functions are a
character scan with none.

One regex for all three is the tempting simplification, and it is wrong in
a way nobody would notice: accepting the colon inline would harvest
references GitHub will not link, so a pipeline would report an issue as
closing when merging the pull request actually leaves it open. The dialects
differ because their producers differ — prose is written by humans for
GitHub's scanner, a generated region is written by tooling for humans — and
that is the rule to apply if a fourth dialect appears.

- **Inline-in-prose** (`harvest`)
  scans running text — `"fixes #12 and closes #13"` — with mandatory
  whitespace and no colon, because that is the spelling GitHub's own
  scanner honours when it decides what a pull request closes. Each hit
  carries offsets; a digit run outside the safe-integer range is skipped
  rather than parsed, since rounding it silently yields a different,
  existing issue number.
- **Bare-line** (`parseBareLine`) takes
  the whole trimmed line as the reference — `"Closes: #12"` — with an
  optional colon, because a generated references region writes one
  reference per line and the colon reads better there. It deliberately
  carries no offsets: the line *is* the reference, so an offset would be a
  constant restated.
- **The closing-list dialect** reads one whole line
  naming several issues — `Closes #247, #248 and #251` — through two entry
  points over one engine: `parseClosingList(line)` answers a `ClosingList`
  (closing keywords only), and `parseReferenceList(line)` answers a
  `ReferenceList`, the superset that also accepts the non-closing
  `referenceKeywords` (`ref`, `refs`, `references`), because GitHub's
  linker links `Refs #N` without closing it. `closing` is the
  discriminator, and `parseClosingList` is the closing-only view of the
  same engine rather than a second parser — a commitlint rule needs the
  strict closing view, a changesets harvester needs the categorized
  superset, and a consumer that fused the two would either link nothing for
  `Refs` or claim `Refs` closes something.

### The list grammar

A whole-line dialect, the bare-line posture rather than the prose one —
after trimming, the entire line must be `<keyword>[:] <ref-list>`:

- Keyword is case-insensitive, and the result carries the canonical
  lowercase form.
- The colon is optional, as in bare-line.
- Whitespace is `[ \t]` only, so embedded newlines cannot smuggle a second
  line into a single parse.
- List items are `#<digits>`, separated by `,`, by `and`, or by the Oxford
  `, and`. At least one item is required, and `#` is mandatory.
- Trailing prose rejects the line — a whole-line dialect that ignored a
  tail would report a partial reading of a line it did not actually
  understand.
- Duplicates are preserved; deduplication is the caller's business.
- Any item whose digits exceed `Number.MAX_SAFE_INTEGER` rejects the whole
  line — the deliberate contrast with `harvest`, which
  skips an unsafe match in prose, because in prose the surrounding text is
  not a claim about the skipped number, while a list line's partial
  reading would misrepresent it as referencing fewer issues than it does.

The keyword tables are derived from the two keyword constants rather than
spelled a second time, so a keyword added to either set cannot drift from
the grammar that reads it, and `closing` is membership in
`closingKeywords`, tested once against a widened set so no call site
casts.

### Drift settlements

Downstream hand-rolled copies of this grammar disagreed with each other.
The kit is the place that settles the disagreement, and each settlement is
a ruling, not an average:

| Question | Settlement |
| --- | --- |
| Keyword set | The canonical nine GitHub documents; narrower downstream variants converge upward. |
| Bare `closes: 123` | Rejected — `#` is mandatory, since GitHub requires it for a same-repo closing reference. |
| The `Refs` category | A separate, non-closing keyword set, surfaced through `parseReferenceList` with `closing: false`. |
| ReDoS posture | The list functions are a single left-to-right character scan with no regular expressions, so worst-case time is linear by construction. No dialect truncates its input. |

One accepted behaviour delta, agreed downstream in advance: the kit's
`[ \t]+` separator is tighter than a `\s+` some downstream copies used — a
whole-line dialect whose separator class contains newlines is not really a
whole-line dialect. The inline harvester keeps that separator class
unchanged and admits the wider `\s` set in exactly one place, the
keyword-to-first-item gap, where the inline posture requires it.

### The companion surfaces

Four surfaces sit beside the dialects, all additive, none reopening a
ruling above:

- **`harvestLists(text)`** — the closing-list
  grammar worn inline (`Closes #123, Fixes #456` on one line), a gap
  neither original dialect covered on its own. Results are
  `HarvestedReferenceList` — a `ReferenceList` widened with `start`/`end`
  offsets. Word boundaries hold on both sides of the keyword; the
  keyword-to-first-item gap admits any whitespace including newlines, while
  list continuation keeps `[ \t]` only, so a list cannot cross a newline;
  an unsafe item anywhere skips the entire candidate rather than yielding a
  partial list; and the `and` separator stays lowercase-only in prose, so
  `closes #1 AND #2` harvests only `#1` — loosening it is a grammar change,
  not a local tweak.
- **`parseBareLines`, `parseClosingLists`, `parseReferenceLists`** — the
  per-line application every call site was writing as a `split("\n")` plus
  an `Option`-collect loop. No line numbers, deliberately: most consumers
  only aggregate the references, and a consumer that needs positions keeps
  its own split loop.
- **`keywordFamily(keyword)`** — the
  close/fix/resolve/ref projection consumers were spelling as
  `keyword.startsWith("fix")`, replaced by an explicit total `Record` keyed
  by every keyword, so a keyword added to either set without a family entry
  is a compile error rather than a silent miscategorization.
- **`collectReferenceLists(text)`** — the per-line composition of the
  whole-line and inline postures, for a text that mixes generated trailer
  lines with human prose. Per line, `parseReferenceList` is tried first —
  colon-tolerant, the line dialect's posture — and only a line that is not
  a whole-line list falls through to `harvestLists` on that same
  line. A line that matches whole-line never also gets harvested, so a
  colon-less trailer line, valid under both readings, contributes its list
  exactly once.

### Out of scope of the grammar

- **Cross-repo and full-URL references.** Neither dialect's consumers emit
  them, and guessing their shape would freeze an API nobody has driven.
- **Issue-state classification.** Issue state is not grammar; a second
  consumer should drive it, and the first will likely want it from the
  client rather than from a parser.
- **A `@changesets/get-github-info` replacement.** That is API-tier work —
  it queries GitHub — so it is `ChangelogInfo`, never part of the grammar.

### Tests of the grammar

`ClosingList.test.ts`, `IssueReferences.test.ts` and `KeywordFamily.test.ts`
carry the drift settlements as executable rulings. A hostility case pins the
list scan: a pathological long line parses in linear time and is not
truncated. `keywordFamily` is asserted over every keyword rather than
sampled, and `collectReferenceLists` over a colon-less line, which contributes
once.

## Testing

`@effect/vitest`, `it.effect`, `assert.*` — never `expect`; tests in
`__test__/`. The test clients `GitHubFixtures`
and `TestArtifactServer` are published by `@effected/github/testing` alone.

- `__test__/integration/built-package.int.test.ts` holds the built package:
  the published `exports`, both files of every export, that `GitHubClient.js`
  reaches neither `@effected/jwt` nor `testing/`, that `Rest` is the one module
  with no runtime exports, and a consumer's run and typecheck.
- `lib/configs/bundle-budgets.json` budgets `GitHubClient.layerFromToken` from
  the root and from `./GitHubClient`, and `none` from `./RetryPolicy`. Their
  `absent` strings hold that a token consumer ships no sealed box, App signer,
  fixture client or GraphQL document class, and a retry-policy consumer no
  client either. The sizes are in
  [the conversion's measurement](../measurements/github-conversion.md).
- Every service module exports `makeTest(overrides?)` and `layerTest(overrides?)`,
  and an unstubbed member **dies when run**, naming itself: calling it only
  builds the effect, and the defect sits in that effect's `Exit` rather than
  escaping the call site as an exception. One internal helper
  (`src/internal/unstubbed.ts`, mirroring `github-actions`) spells the death
  once; a value member (`settings` of `GitHubRepository`, `list` of `WorkflowDispatch`)
  holds the dying effect itself and names itself as read, so building the
  double never dies.
- Tests drive the real client through core's `FetchHttpClient.layer` over a
  scripted `fetch` (`fetchClient` in `packages/github/__test__/fixtures.ts`),
  the `HttpClient` an application provides at its edge, not a double of this
  package's own service, so route expansion, the transport,
  classification, header capture, retry and
  link-following pagination are all genuinely exercised. The comparison walk
  continues from the response URL, so the harness defines it. Route
  expansion percent-encodes path parameters, so assertions run
  against the recorded decoded path rather than the URL.
- Route expansion is pinned against `@octokit/endpoint` (a devDependency
  oracle) by `__test__/endpoint.test.ts`, over every route literal in `src/`;
  the `Link`-header walk's shapes and stops by `__test__/pageWalk.test.ts`;
  `sendOver` by `__test__/http.test.ts`.
- `GitHubClient.makeTest` / `layerTest` and `GitHubFixtures.layer`
  refuse what the live client refuses (a reserved `baseUrl` / `url` /
  `request` / `method` parameter, a top-level `url` body field, a route off
  github.com's REST root, a body or GraphQL variables JSON cannot hold,
  variables the document's schema refuses) with
  the same `kind: "refused"` error, through the shared
  `src/internal/confinement.ts` and `src/internal/wireBody.ts`; a refused call is not recorded
  in `requested`. See [the REST client](../interfaces/github-rest-client.md).
- `TestArtifactServer` is an `HttpClient` for `WorkflowArtifact.download`
  alone: the API route and the storage host it redirects to, in memory, with
  the requests recorded. It is not a table in `GitHubFixtures`, because a client
  double has no transport, and the redirect, the retry with a new address, the
  size limit and the rule that storage gets no token are the transport's. Its
  script has an answer per request (`bytes`, `storage` or `api`), so a test
  names a case and not two responses.
- One recorded-fixture client double (`GitHubFixtures.layer`) exists
  and reimplements nothing: it pages recorded arrays through the same
  pagination engine the live layer uses and records the page requests it
  issued (`RecordedCall`, carrying `kind` and params), which is what makes
  truncation testable and what makes normalising writes testable. A raw 409
  recorded under `paginate` stands for the first page, so it is an empty list
  unless the read passes `firstPageConflict: "fail"`.
- An unstubbed fixture route dies naming the route (`unstubbed: "die"`, the
  default); a recorded `GitHubError` value is how a suite stubs a 404, a 422
  or a rate limit deliberately, and a `GitHubGraphQLError` recorded under
  `graphql` fails that document. A `GitHubError` or a raw failure recorded there
  dies naming the document under every `unstubbed` setting, since it is a REST
  failure. A missing fixture is test wiring, not a
  domain outcome, and a typed failure is only loud in code that does not
  catch — a consumer catching `GitHubError` per resource turns a missing
  stub into a different execution path whose failures name no fixture.
  `"fail"` restores the typed not-found and `"empty"` serves an empty value
  for a suite whose subject is decisions rather than endpoints. A `graphql`
  document follows the same setting: its typed failure is a
  `GitHubGraphQLError`, and its `{}` is not decoded, as under
  `requestDecoded`. `fixtures.requested` records every call as a
  `RecordedCall` — `kind`, `route` (the document name for `graphql`), the
  params it was made with (GraphQL variables as the document's schema encodes
  them, so a suite sees the wire), and `perPage` for a paginated read — so a suite
  can assert what a method *sent*, which is the question a normalising
  write turns on.
- Repairing fixtures after a route moves is where a false green gets
  manufactured — see
  [repaired fixtures go green on an impossible state](../gotchas/repaired-fixtures-go-green-on-impossible-state.md).
- Pure classes get pure tests, with no layer at all; the byte budgeter gets
  a property test over multi-byte and four-byte code points.
- A pagination-forwarding test exists per paginating method.
- The App suite generates a real RSA key and signs for real.
- Mutating the edges — the page bound, the byte budget, the already-exists
  classification, the retry predicate — is expected to turn the suite red.

Run subset suites root-relative with coverage disabled.

## Observability and build

Named spans on every public fallible boundary, with stable identifiers only
in annotations — the route, the coordinate, the resulting status, the page
count, the failure kind — and never a token, a private key, a request or
response body, or GraphQL variables (which routinely carry node ids and
comment bodies). Span names are `effected.github.<Module>.<operation>` and
attribute keys come from the `Attr` registry in `src/internal/telemetry.ts`.
Retries log at debug, one line per retry, and that is the only logging in the
package.

The scope of a narrowed installation token (its permissions and repositories)
is in no attribute either.

Every request, the REST transport's and `GitHubUserAuth`'s alike, goes through
one transport, `src/internal/http.ts`: the application's `HttpClient` (every
live client, App and user-auth layer requires it in `R`), which the REST
transport sends over through `sendOver`. That transport is the one place the HTTP metrics count:
`effected.github.http.requests` (by method and status class),
`effected.github.http.duration` and `effected.github.http.retries`, each
attempt's body read inside the measured region. The recording is
`@effected/http`'s `HttpMetrics.instrumentWithBody` and `recordRetry` over
the instruments `src/internal/metrics.ts` declares, and the client is
wrapped in `HttpTracing.withoutPropagation`, so it sends no trace context to
GitHub, but core's own HTTP client span still records under the package's
span. The requests that mint, refresh or revoke a credential (`GitHubApp.token`
and `revoke`, every `GitHubUserAuth` call) and `WorkflowArtifact.download` run
under `Effect.withTracerEnabled(false)`, so the operation's own span is the only
one. Why it is built this way:
[github sends through HttpClient](../decisions/github-httpclient-transport.md).

Build through `pnpm build --filter @effected/github`. Naming third-party
generic types on a public signature is fine — API Extractor resolves a
declared dependency's types as externals — so the only suppressed build
entries are the synthesized schema-class bases. A module's `layer` constant
must wrap its factory in an arrow or it throws an access-before-initialization
error at import time while typechecking clean
(`packages/github/src/GitHubClient.ts`).

## See also

- [the issue-reference grammar is in `github`](../decisions/issue-references-in-github.md)
- [why `github` owns its REST transport](../decisions/github-owns-its-rest-transport.md)
- [why `github` owned the octokit runtime](../decisions/github-owns-octokit-runtime.md) (superseded)
- [the sealed-box primitives are copied into `github`](../decisions/sealed-box-primitives-copied.md)
- [the GraphQL schema is not owned here](../limitations/github-graphql-schema-not-owned.md)
- [branch reset closes an open pull request](../gotchas/branch-reset-closes-pull-request.md)
- [repaired fixtures go green on an impossible state](../gotchas/repaired-fixtures-go-green-on-impossible-state.md)
- [the github-split program](../glossary/github-split.md)
- [tiers retired for three gates](../decisions/tiers-retired-for-three-gates.md)

[^grammar-bundle]: Measured on 2027-01-02 with `measure` of
    `lib/scripts/bundle-budgets.ts`, `effect` external, from the package root:
    `collectReferenceLists` 2,363 bytes under rolldown and 2,408 under esbuild,
    `harvest` 519 and 538, `keywordFamily` 419 and 487.
