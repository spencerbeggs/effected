---
type: Interface
title: "@effected/github App authentication"
description: The App JWT, installation-token lifecycle, and the seam the GitHub Actions runtime bridges on.
status: stable
x-okfit-kind: api
resource: ../../packages/github/src/GitHubApp.ts
tags: [bundle, security]
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T10:29:44Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:11:25.629Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-31T19:39:48Z
  - by: human:spencer
    at: 2026-11-21T21:05:38Z
  - by: human:spencer
    at: 2026-11-21T21:26:34Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-14T20:14:50Z
  - by: human:spencer
    at: 2026-12-23T19:01:50Z
  - by: human:spencer
    at: 2027-01-02T16:26:35Z
x-okfit-integrity:
  generated:
    body: 43ea1719f844d1b9
  verified:
    by: human:spencer
    at: 2027-01-02T16:26:35Z
    content: 3db9e96ef2dbd9e8
    resources:
      '../../packages/github/src/GitHubApp.ts': 9e817c1f2215ebe9
---

# @effected/github App authentication

App authentication is the third way to get a client: an RS256 App JWT signed
through `@effected/jwt` on core `effect/jose` and its `Signature` service, installation tokens minted through the same typed
route table as every other call, and a lifecycle that enriches, expires,
re-mints and revokes them. Bot identity and the DCO signoff trailer it
renders come with it, because they are projections of the same token.
Package-wide framing — including why the OAuth-carrying auth package was
dropped — is in [the `github` module](../modules/github.md).

It is split into its own module because it owns the one dependency a
token-only consumer must not link: the JWT signer. That reachability
constraint, not style, decides which module carries the App-authenticated
client layer. It also carries the seam `@effected/github-actions` builds its
phase-oriented token bridge on: what belongs here is the token and its
lifecycle, while the bridge that persists one across a phase boundary stays
Actions-side.

## Where the App client layer lives

The house convention is a module that exports its service class with `layer`
beside it, and variants as suffixed exports. That convention and the reachability invariant collide
exactly once: the client has five constructors, three of which need the JWT
signer (installation, app-itself and cached-token), and the exports of one
module share its imports. Putting the App-authenticated client layer in the
client module would make every token-only consumer's import reach the signer.

Resolution: the module that owns the heavy edge owns the layer.
`packages/github/src/GitHubApp.ts` exports both its own service layer and a
client layers — `layer`-family exports producing another service's layer.
The naming rule that generalizes: a cross-service layer belongs to the
module that owns the dependency the layer needs, not to the module that
declares the service, because a heavy dependency must not follow the service
into every import of it.

## The private key

`GitHubApp.Credentials.privateKey` is a `Redacted` PEM, read only at the import call
inside `@effected/jwt`. PKCS#1 (`BEGIN RSA PRIVATE KEY`, what github.com
hands out) and PKCS#8 are both accepted on every runtime with WebCrypto,
Cloudflare workerd included: core's `KeyFormat.pkcs1` reads a PKCS#1 key and
re-encodes it as PKCS#8 in-process, so no `openssl` conversion step exists. A key whose newlines arrive
escaped as the two characters backslash and `n` — the one-line form an
environment variable carries — is accepted, matching the signer it replaced.
The key must be RSA of at least 2048 bits; anything else is a `jwt`-kind
failure carrying the `JwtError` as its cause.

## The Signature requirement

`GitHubApp.layer`, `GitHubApp.layerWith`, `GitHubApp.layerClient` and
`GitHubApp.layerAppClient` require core's `Signature` service in `R`; the
application provides `Signature.layerWebCrypto` over
`SecureRandom.layerWebCrypto` once at its edge. The layer captures the
service when it is built, so the `GitHubApp` methods and the client's
re-signing keep `R = never`. The same four, and
`GitHubApp.layerCachedClient`,
also require the application's `HttpClient.HttpClient`: every request,
token mints included, goes through it (see
[github sends through HttpClient](../decisions/github-httpclient-transport.md)),
and `GitHubApp.Options` has no `fetch` option. The App JWT's wire shape is
pinned by test:
header `{"alg":"RS256","typ":"JWT"}`, claims `iat`, `exp`, `iss` in that order.

## Three client layers

- **As an installation** (`GitHubApp.layerClient`): mints on build, so a
  misconfigured app fails construction; re-mints a minute before expiry and
  revokes the token it replaces; revokes the last on release.
- **As the app itself** (`GitHubApp.layerAppClient`): an App JWT, signed
  locally (building the layer makes no request), lives nine minutes and is
  re-signed a minute before expiry; nothing to revoke. It reads the caller's
  credentials again for each signature, on purpose: a changed key is used from
  the next one, with no new layer. The old key must stay valid for the nine
  minutes a JWT it signed may still be sent. It authenticates only
  `/app`, `/app/*` and the three JWT-only installation lookups
  (`/repos/{owner}/{repo}/installation`, `/orgs/{org}/installation`,
  `/users/{username}/installation`); installation-scoped routes answer 401.
  The motivating consumer is a webhook redelivery sweep, which the
  `AuthenticatedApp` resource service types over this layer.
- **From a cached token** (`GitHubApp.layerCachedClient`, over
  `GitHubApp.cachedToken`): see below.

Both rotating layers share one engine, and concurrent requests that find the
credential spent rotate **once**: a one-permit lock with a re-check after
acquiring, so N waiters cause one mint and no fiber's in-use token is
revoked by another's rotation.

## Tokens across request scopes

A program that authenticates per request scope — a Cloudflare Worker
handling a webhook — would mint a fresh installation token every time.
`GitHubApp.cachedToken(request)` reads an `InstallationTokenStore` first:

- The store is a `Context.Service` seam under a **string key that is never
  token text** (see [the key](#a-narrowed-token)), holding the token's JSON
  encoding. That encoding contains the raw token, so encryption at rest is the store's job. `layerMemory` keeps it
  in process; a Worker backs it with KV, a Durable Object or D1. The store's
  module imports nothing but `effect`, so an implementation never links the
  JWT signer.
- `installationId` is required, and refused when it is absent: discovery per
  request would defeat the cache. A stored value that will not decode, or a token within `margin`
  (five minutes by default) of expiry, is a miss; the token is minted and
  written back with a TTL of its expiry minus `margin`. A token issued with
  less than `margin` to live is returned once and not stored.
- A store that fails or dies never fails the call (a miss on `get`, ignored
  on `set`); only interruption propagates.
- **A cached token is never revoked**, not even on release — another scope
  or isolate may be using it. Within one process, concurrent misses for one
  installation and scope are single-flight: one mint, and the waiters get
  `source: "joined"`. Across isolates two misses may still both mint; the
  store may span isolates, so the kit cannot lock it, and that is accepted.
- `layerCachedClient`'s transport options configure the client, not the
  mint: the edge's `GitHubApp` layer mints, so on GHES it must be built with
  the same `baseUrl`.

## A narrowed token

`TokenRequest` takes `permissions` (GitHub's permission name to `read`,
`write` or `admin`), and `repositories` (names without the owner) or
`repositoryIds`. They go to GitHub's token route as `permissions`,
`repositories` and `repository_ids`; with none of them the request has no
body. Every member that takes a `TokenRequest` narrows, a rotating
`layerClient` with the same scope each time it mints.

- **Refused before anything is sent**, as `kind: "token"`: an empty
  permission map, an empty repository list or name, a repository or
  installation id that is not a positive safe integer, names together with ids, and a field or value
  of the wrong type. A level that is a string is sent, known or not.
  GitHub's docs describe names or ids, and do not say what an empty list
  means, so an empty one could widen the token.
- **`kind: "permission"`** is a permission the installation lacks, or has at a
  lower level than the one asked for. GitHub documents only a 422 there, so
  the kind rests on that status and on what the two known messages end with,
  "permissions requested are not granted to this installation", in any case
  and with or without its period. "The level of access for permissions
  requested are not granted to this installation." was seen from GitHub on
  2026-12-23, for `write` where the installation had `read`. "The permissions
  requested are not granted to this installation." was seen on the same day,
  with status 422, for a permission the installation lacks altogether.
  Every other refusal is `token`, and so would a changed wording be. A
  repository that does not exist or that the installation cannot reach is a
  422 of kind `token`, also seen on that day.
- **`GitHubAppError.status`** is the status of the `GitHubError` that is the
  cause, for every kind, and is absent when GitHub gave no failure status: a
  request refused before it was sent, a signing or transport failure, or a
  success the package could not use. The message does not have it.
- **The request is copied once**, lists and permissions map included, at the
  start of each run of `token`, `scopedToken` and `cachedToken`, and when
  `layerClient` builds. Discovery, the key, the flight, the comparison, the
  mint and every rotation read the copy. A caller that changes its request
  during a call would otherwise put a token of one scope in the store under
  another. A run that starts later sees the change. A built `layerClient`
  does not: its copy has the credentials too, so a changed key needs a new
  layer.
- **What GitHub granted is not compared with what was asked.** GitHub adds
  `metadata: read` by itself; `InstallationToken.permissions` and
  `TokenPermissions` serve a caller that wants the comparison.

The cache keeps scopes apart, and does not depend on the store for it:

- **The canonical scope** is JSON of the sorted permissions with their levels
  and the sorted repositories, names in ASCII lower case, duplicates dropped.
  No name can pass for a separator.
- **The store's key** is the installation id in decimal for a token that is
  not narrowed, and the id, a colon and 16 hexadecimal digits for a narrowed
  one: `42` and `42:df5a7e651500f025`. **The id, alone or followed by a colon,
  is a contract**: a store deletes an installation's tokens by the exact id
  and the prefix `42:`. The prefix without the colon also matches installation
  421. The digits are no contract. They are core's `Hash.string`
  over the canonical scope in both directions. It is synchronous, so
  `cachedToken` needs no `Digest` in `R`, and it is not collision resistant.
  One direction alone gives two short names that differ in two adjacent
  characters the same hash often enough to matter.
- **The stored value** of a narrowed token has the whole canonical scope
  beside the token, and is served only when the scope is equal to the
  request's. A token that is not narrowed is stored as a bare
  `InstallationToken`. Neither shape decodes as the other. So colliding keys,
  or a store that drops part of the key, cost a mint and never answer a token
  of another scope.
- **Single flight** joins on the installation and the whole canonical scope,
  not on the key.

The scope is in no span attribute and no log.

**A minted token is in no span's result.** The mint request runs with tracing
off, so `effected.github.GitHubApp.token` is the span that times it. Two spans
would otherwise end with the reply: `GitHubClient.request` with its data, and
core's client span with the response, whose text core keeps. Metrics still
count the request. A caller that mints through `GitHubClient.request` itself
gets both spans. Of any other request, core's client span ends with a response
that holds the request, its `authorization` header included; core redacts the
header in the span's attributes only. The OTLP exporter sends no result.

**A success reply that is not what GitHub documents is a `GitHubAppError`**,
never a defect: `token` for a mint, `installation` for a reply that is no list
or has an entry with no usable id, `identity` for the app or its bot user. Replies are read
as unknown, whatever octokit's types say. An app with no slug is such a reply, so
`GitHubApp.identity` never looks up the user `[bot]`. It leaves out a bot
user it cannot read, as it does one it cannot fetch.

## Verifying Actions OIDC tokens

`ActionsOidc.verify(token, { audience })` is the inbound half: a workflow
proving to your service which repository, workflow and run it is. It
verifies against GitHub's JWKS for the github.com Actions issuer through
`@effected/jwt`'s `JwksResolver` (keyed on the configured issuer, never the
token's `iss`), with a **mandatory, non-empty audience** because one JWKS
signs tokens for every relying party, and decodes camelCase claims with
numeric ids. Authorize on immutable ids (`repositoryId`,
`repositoryOwnerId`) plus `jobWorkflowRef`, never on a repository name,
which can be registered again after deletion. `refProtected` is decoded from
the wire's `"true"`/`"false"` and required, so a token without it, or with any
other value, fails as `claims` rather than defaulting; `refType` (`branch` or
`tag`), `baseRef` and `headRef` (empty outside pull request events) are
required too. A decision about the ref requires `refProtected` in addition to
the relying party's ref policy, never in place of it: a protected tag and every
other protected branch also carry `refProtected: true`, so a branch-only gate
also checks `refType` and keeps its allowlist on `ref`. GHE.com enterprise issuers and
GHES issuers are refused. The module reaches `@effected/jwt` and not
the REST transport.

## The token lifecycle

The service mints an installation token, mints one scoped to an `Effect`
`Scope` with best-effort revocation on close, revokes explicitly, enriches
with the App's identity, and lists installations. The token itself is a
schema class with a JSON-encodable encoded form — the redacted value
encodes to the raw string and the expiry to an ISO string — which is
precisely what lets `@effected/github-actions` persist it across a phase
boundary.

Six deliberate shapes:

- **Expiry is enforced, not merely persisted.** An expiry that is stored and
  read nowhere means a long-running phase outliving the roughly one-hour
  token simply starts failing with an unauthorized status and no
  explanation. The token can answer whether it is expired, and the App client
  layer re-mints inside a small skew window before it sends. The expiry is the
  only trigger: a request that GitHub answers `unauthorized` fails so, with no
  re-mint and no second try.
- **A failed re-mint keeps its nature.** `makeRotatingClient` reports it in the
  request's own channel, with the `GitHubAppError` as its cause: `transport` or
  `rateLimited`, with the advised delay, when the `GitHubError` under it had
  that kind, and `unauthorized` for everything else. The layer's `RetryPolicy`
  on each request is the only retry. So before a client request is sent, a
  renewal sends, in this order and each up to `maxRetries + 1` times (five by
  default): the `DELETE` that revokes the held token, whose failure is ignored;
  with no `installationId`, each page of `GET /app/installations`; and the
  token `POST`. A request that fails for good ends the renewal there, except the
  `DELETE`. The held token is kept when a mint fails, so the next client request
  renews again from the `DELETE`, for a token that is already revoked if the
  first one got through.
- **Bot identity is not on the service shape.** A synchronous member on a
  service forces every mock to a full implementation, so it is a pure class
  in a module of its own, with `BotIdentity.fromApp` for an App's identity and
  `BotIdentity.githubActions` for the well-known Actions bot, plus an instance
  projection off the token. It is not
  wrapped in `Effect.succeed`.
- **Installation discovery is environment-free and not hand-paged.** It
  matches installations against the repo coordinate when one is provided or
  an explicit owner — never a repository slug read from the environment,
  which would be env-coupled auth inside the auth layer — and it walks the
  installations endpoint through the client's real paginator instead of a
  link-header regex.
- **Identity keeps its documented quirk.** The bot-user lookup rejects an
  App JWT, so it bears the installation token when one is supplied and
  otherwise runs unauthenticated at GitHub's anonymous rate limit. That is
  GitHub's behaviour, not a defect, and it surfaces as an identity-kind
  failure rather than a silent degrade.
  The identity member treats the bot user as optional enrichment and
  omits its id when the lookup fails; the bot-user member is the strict
  read, failing identity-kind instead, for a caller that authorizes on the
  bot's id — a missing id there is an error, not a degraded answer.
- **Revocation stays best-effort and keeps its exact authorization scheme**,
  which GitHub is specific about.

## Signoff is part of identity

Bot identity renders the DCO trailer, from the type that owns the data.
Commits created through the Git Data API bypass the porcelain's own signoff,
so no tooling adds the trailer, and a hand-built one that is subtly wrong —
casing, spacing, brackets — fails late as a red compliance check on someone
else's pull request. Whether a missing identity falls back to the
well-known Actions bot stays the caller's policy: that is a decision about
attribution, not about formatting.

## The seam the Actions runtime needs

The phase-oriented bridge — provision in `pre`, persist, mask, dispose in
`post` — stays out of this package; it is Actions-shaped by construction.
What this package owes it is a surface it can build on without reaching
inside, documented per exported member:

| The Actions runtime needs | This package provides |
| --- | --- |
| mint a token in `pre` | the token member |
| mint with automatic revocation | the scoped token member |
| enrich with bot identity | the identity member |
| persist across the process boundary | the token's JSON-encodable encoded form |
| rebuild a client in `main` from a persisted token | the token client layer |
| revoke in `post` | the revoke member |
| render a committer identity | the pure identity class |

Two things this package deliberately does not do, both because they are the
caller's concern: masking (a runner output command) and persistence (the
runner's state file stores plaintext by GitHub's protocol, which a redacted
value cannot survive by design).

**The two packages' option shapes are not a shared field set, and reading
them as one is a live trap.** This package's token request has `permissions`,
`repositories` and `repositoryIds`, which ask GitHub for a narrower token. The
Actions bridge's options have none of them. Theirs is `required`, which is
compared with what the minted token reports GitHub *granted* and changes
nothing about the token.
