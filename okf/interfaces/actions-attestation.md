---
type: Interface
title: actions-attestation
description: OidcTokenIssuer, ActionsIdentityToken and ActionsProvenance — the runner-shaped adapters that close sbom's inverted contracts.
status: stable
x-okfit-kind: api
resource: ../../packages/github-actions/src
tags:
  - architecture
  - security
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T10:29:44Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:12:24.796Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-23T01:02:08Z
  - by: human:spencer
    at: 2026-10-29T00:43:21Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-31T01:26:18Z
  - by: human:spencer
    at: 2027-01-02T16:26:32Z
x-okfit-integrity:
  generated:
    body: bc8a689eebdeafa9
  verified:
    by: human:spencer
    at: 2027-01-02T16:26:32Z
    content: bae154b65f6aeb1d
---

# actions-attestation

## Contract

Three modules: the runner's OIDC token issuer, and two adapters —
`ActionsIdentityToken` and `ActionsProvenance` — that close the inverted
contracts [`sbom`](../modules/sbom.md) requires: the identity contract
declared in [`jwt`](../modules/jwt.md), and the provenance source. What lives here is the
runner-shaped half only: reading the token-request variables a workflow
grants itself with `id-token: write`, and handing the resulting identity
and workflow facts to a package that must not know it is running inside an
Action. What an attestation *is* — the statement, the predicate, the
envelope and the signing — stays in `sbom`.

The dependency edge points `github-actions → sbom`, never back: `sbom`
must not depend on the Actions runtime, so the adapters that close its
contracts live here. Taking the edge the other way would drag a required
`@effect/platform-node` peer into every SBOM consumer.

### `OidcTokenIssuer`

Lives here because it reads the runner's token-request variables, which
exist only when a workflow declares `id-token: write`. Its surface is the
token and the token's decoded claims — a typed value, not a nullable
hand-parse at the call site, which is what keeps the provenance path
testable with a synthetic decodable double. The claims are
[`github`](../modules/github.md)'s `ActionsOidc.Claims`, decoded through
`Oidc.decodeUnverified` (see
[one Actions OIDC claims class](../decisions/actions-oidc-claims.md)).

The decode deliberately does **not** verify the JWT signature: the token
comes from the runner's own token-service endpoint over TLS, so the
transport is the trust boundary; the claims populate a provenance
predicate rather than a trust decision; and verifying would require a
key-set fetch, turning a pure decode into a network call. A consumer
needing a *verified* token needs a different operation with a different
name and a different error channel, not an option on this one.

The live issuer **masks every token at issuance**: the raw JWT is registered
with the runner's log filter through `Secret.mask` at the one point every
token passes, before `token` wraps it in `Redacted` and before `claims`
decodes it, so a consumer that declassifies and logs it, or a decode failure
whose cause carries it, prints a redaction. `OidcTokenIssuer.layer` therefore
requires `ActionOutputs`. The caveat `Secret.mask` records holds: the mask
line spells the token, so it is itself the leak wherever the runner is not
parsing the step's stdout. In a detached worker, mint in the parent and
compose `ActionOutputs.layerDetached` in the worker, where the mask is a
no-op. An action that lets other processes write to its stdout cannot rule
the case out either: a child printing `::stop-commands::<token>` and never
resuming stops the parsing, and every later mask line prints a token in
clear. For that action `OidcTokenIssuer.layerUnmasked` is the live issuer
with no mask at all, requiring only `ActionEnvironment` and `HttpClient`;
the action's own `ActionOutputs` and its `setSecret` uses are untouched, and
the token stays `Redacted`, but a token printed anywhere else in the step is
no longer redacted by the runner. The default stays masked.
`ActionsRegistryCredential.workload` masks the identity token again,
unconditionally, so a token from any issuer a consumer provides is covered;
a second `::add-mask::` of one value is harmless.

`OidcTokenError`'s `reason` tells a transport failure from an answer:
`unreachable` is a request that got no answer, and `refused` is a status
outside 2xx. It is a union of two classes sharing the `_tag`
`"OidcTokenError"`: `OidcTokenRefusedError` (`refused`, with a required
`status: number`) and `OidcTokenFailedError` (`unavailable`, `unreachable`,
`malformedResponse`, `malformedToken`, `missingClaims`, no status), so
`Effect.catchTag("OidcTokenError", …)` catches both and a `switch` on
`reason` narrows `status` to a `number` in its `refused` arm. The name is
also a value: `new OidcTokenError({ reason, … })` builds the member its
`reason` names, `instanceof OidcTokenError` holds for either, and
`OidcTokenError.isTransient(error)` is the kit's one retry classification
(`unreachable`, or `refused` with a 429 or a 5xx; every other reason is
permanent). `OidcTokenError.isTransientStatus(status)` exports the status
half of that rule, 429 or any 5xx. `OidcTokenError.schema` is the union's schema, for a consumer
that carries the error inside a schema of its own (an RPC failure, a
journal entry): decoding rejects a `refused` with no `status`, and a
`status` on any other reason is dropped, as on its class. The issuer itself
does not retry. Why one tag over two classes
is the [same-tag union variant](../decisions/github-actions-per-reason-tagged-errors.md#the-same-tag-union-variant).

### `TestOidcRunner`

The issuer's doubles (`layerTest`, `layerFor`, `recording`) replace the
issuer. `TestOidcRunner.make` replaces the runner under it instead, so a test
runs the live `OidcTokenIssuer.layer` end to end: its `env` is the two
token-request variables and its `httpClient` answers the token route, checking
the bearer (401 otherwise, 404 for any other URL) and minting a token for the
request's `audience`, or for the repository owner's URL when none is named, as
the runner does. Every token is signed by an `@effected/jwt/testing`
`TestIssuer` made under `ActionsOidc.ISSUER`, the one issuer
`ActionsOidc.verify` accepts, over `ActionsOidc.testClaims` with the caller's
overrides, and carries its own `jti`, so two tokens minted in one second
differ. The issuer's `layerResolver` verifies a minted token; nothing reaches
the network. `handle(request: Request)` is the route as a web-standard
handler, and `httpClient` is built over it, so there is one implementation:
`handle` matches the path and leaves the host to whatever server mounts it,
for a suite whose action under test runs as a separate process and needs a
real loopback URL; `httpClient` adds the runner's host. `envFor(origin)`
answers the two variables pointed at such a server (its path and query
replaced by the route's, the query kept because the issuer appends
`&audience=`), and `tokens()` answers each token minted, as plain strings in
mint order beside `audiences()`, so a test can search an action's output
for them.

Signing is real asynchronous WebCrypto, so under `TestClock` a token signed
per request does not exist yet when one `TestClock.adjust` runs after
forking a token request and a sleep (a retry's backoff), and the sleep
waits for good. `make({ presign: [...audiences] })` signs the tokens up
front instead, one per entry (`undefined` for a request naming none), and
the route answers from them with no asynchronous step, so such a test stays
on `TestClock`. Once `presign` is given nothing is signed per request: a
request whose audience has no token left is a defect naming it, never a
refusal, and every token's `iat` and `exp` are `make`'s clock time and ten
minutes later.

It is a free-standing export in a module of its own rather than a static on
`OidcTokenIssuer`: a class's statics stay with the class in a bundle, so a
static reaching `TestIssuer` would put test code in every action that uses the
issuer. No other module imports it, which
[the reachability test](../modules/github-actions.md#bundle-reachability)
pins, and a bundle of an entry importing only `OidcTokenIssuer` holds no
`TestIssuer` module.

### `ActionsIdentityToken`

The layer closing `sbom`'s identity contract over the issuer, so an action
wanting a signed attestation does not write the adapter itself. `sbom`'s
own static-token layer remains the path for a consumer that already holds
a token.

### `ActionsProvenance`

The projection from the runner's OIDC claims to `sbom`'s SLSA provenance
predicate. The predicate constructor is total and takes camelCase fields;
the claims arrive as `ActionsOidc.Claims`, camelCase with integer ids, so
the projection renders the ids back to the strings the predicate carries.
The fields are close cousins, so transposing the repository id and
the repository-owner id compiles, typechecks and produces a validly
signed attestation asserting the wrong provenance — owning that rename
once is the module's whole point.

The server URL is read as an optional variable with a `github.com`
default, not through the strict context projection, because a missing
server URL has a correct answer (enterprise runners set it;
github.com consumers should never think about it) — the upstream toolkit
reads the same variable with no default and writes the literal string
`undefined` into every URL it builds. The OIDC error passes through
untouched — not caught, not defaulted, not wrapped — because whether
attestation is mandatory or best-effort is the consumer's own policy. The
construct ends at the predicate: statement assembly, signing and upload
stay consumer glue over `sbom`'s signer and `github`'s attestation
surface.

## Stability

`OidcTokenIssuer`, `ActionsIdentityToken` and `ActionsProvenance` are the
contract surface, and `TestOidcRunner` is their test double. The claims shape decoded by `OidcTokenIssuer` mirrors
GitHub's own OIDC token, which this package does not own and cannot pin
against a schema of its own.
