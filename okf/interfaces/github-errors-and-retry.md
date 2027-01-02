---
type: Interface
title: "@effected/github errors and retry"
description: Seven shared error classes, one classification step, and one retry policy driven by GitHub's own headers.
status: stable
x-okfit-kind: api
resource: ../../packages/github/src/GitHubError.ts
tags: [bundle]
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T15:18:09Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:11:34.761Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-29T00:43:21Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-14T20:14:50Z
  - by: human:spencer
    at: 2027-01-02T16:26:37Z
x-okfit-integrity:
  generated:
    body: e2ef964476a6fada
  verified:
    by: human:spencer
    at: 2027-01-02T16:26:37Z
    content: a18380b072f30e47
    resources:
      '../../packages/github/src/GitHubError.ts': 308fc78f45c12076
---

# @effected/github errors and retry

Seven shared error classes, one classification step and one retry policy make
up the package's error handling: an error for REST, one for GraphQL, one for
App authentication, two for the OAuth user flow, one raised by the pure
permission comparator and one by the repository patch builder. Each carries a
discriminant of its own to branch on (`kind`, or `remedy` on a final user-auth
refusal), and the REST and GraphQL ones are what every recovery from a wire
failure routes on.
Classification happens at a single boundary mapper, and the retry schedule
reads GitHub's own rate-limit headers. Resilience is a package-wide
property rather than a property of any one transport:
[the REST client](github-rest-client.md) raises most of what is classified
here and [the resource services](github-resources.md) consume the
discriminant; package-wide framing is in
[the `github` module](../modules/github.md).

## Seven errors, and classification happens once

The package declares one error for the REST surface, one for GraphQL, one
for App authentication, two for the OAuth user flow
(`GitHubUserAuthFinalError` and `GitHubUserAuthTemporaryError`), one raised by
the pure permission comparator and one, `RepositoryPatchError`, by the
repository patch builder (`packages/github/src/GitHubError.ts` and its
siblings).
`RepositoryPatch.makeResult` answers it and `makeUnsafe` throws it for a key
no patch may carry, before anything is sent; its `kind` is its own
(`reserved`, `graphqlOnly` or `declared`). A resource module that can fail in
a way of its own declares that error itself, such as `ArtifactGoneError` or
`RunTimeoutError`. The transport
constructs the first two, so each is declared under `src/internal/`
(`githubError.ts`, `graphqlError.ts`) and re-exported by its module. Classification
happens in exactly one place, the shared classifier, reached through
`GitHubError.fromResponse(operation, { status, headers?, body? }, nowMillis)`
for a REST answer (the package's own transport calls it for every failed
response, and a consumer calls it for a raw HTTP response; header names in any case; the body's
`message` sanitized, and the reason is that message or `HTTP <status>`;
`nowMillis` required, because it turns an
absolute rate-limit reset into a delay). Nothing else in the package
inspects a status code or a message. A test records a raw response with
`GitHubFixtures.makeRawFailure(...)` on the fixture client, which classifies it at
call time against `Clock`, so a test about GitHub's actual answer runs the
real classifier rather than a hand-built error.

The load-bearing field is `kind`: not-found, already-exists, rejected,
refused, unauthorized, rate-limited, transport, decode
(`Kind` in `packages/github/src/internal/githubError.ts`). It is what replaces every string
sniff, and the sizing follows what consumers actually read — a reason
string, a status, an operation name and a tag — so nothing beyond those is
mandatory. `operation` names the resource method or the raw route; `reason`
is the human-readable field consumers interpolate; the rest are optional
with ergonomic statics filling them from the value the mapper already has.

- **`retryable` is derived, not stored** — the kind already carries it —
  while a server-advised delay survives as an optional field because the
  retry schedule reads it off the error.
- **`refused` is the package saying no, and it never carries a status.** An
  empty branch or tag name, a directory or an over-size file read as text, and
  a tag that resolves to no commit fail with it, built by
  `GitHubError.refused(operation, reason)`. No status is invented for a refusal
  GitHub did not make. `retryable` is false, so the retry policy never repeats
  one. Every local refusal is one: also a request the client will not send to
  another host, an upload to another origin, a download through an `HttpClient`
  that follows redirects, an unusable label name, and a poll that could not end. So `rejected` is always an answer
  from GitHub. `GitHubGraphQLError` has the kind too, for variables the
  document's schema refuses or JSON cannot hold: as a `transport` failure the default policy would repeat a request that
  can never be built.
- **"Already exists" is first-class on both channels**, REST and GraphQL. It
  closes a consumer that lowercased a message and grepped it for two
  words — and the upsert operations make even that unnecessary.
- **A 422's validation entries ride on the error, not only in its kind.**
  GitHub documents six `errors[].code` values; only `already_exists` gets
  a kind of its own, and it is read from the code first because some
  endpoints (creating a release for a tag that has one) send no message
  at all. The other five classify as rejected and stay inspectable through
  the `validation` field and `hasValidationCode`. `missing` is deliberately
  not `notFound`: it names a resource the request referred to, not the one
  it acted on, and routing it there would let a not-found recovery swallow
  a bad argument. A bare-string `errors[]` entry, which some endpoints
  send in place of an object, is read as that entry's `message`, so an
  already-exists sentence there still classifies as already-exists. The
  octokit runtime reached it through the thrown error's message, which
  appended every entry's JSON.
- **The predicates refine any value, and never to `GitHubError` whole.**
  `hasKind`, `hasValidationCode` and `isBadCredentials` take `unknown`, so
  `Effect.catchIf` accepts them on a channel that also holds a
  `GitHubGraphQLError`, which they never match. `catchIf` removes the refined
  type from the error channel, so each refines to a part of `GitHubError` (the
  kinds listed, `validation` present, `status` 401): a predicate that refined
  to `GitHubError` would type an unmatched failure as handled. `hasKind`
  refines nothing only for a kind typed as the whole `Kind` union, or for every
  kind listed; a union of a few kinds refines to those. They read the tag, as
  `Effect.catchTag` does, so an error from another copy of the package matches.
- **A schema failure never escapes.** The decoding request and the GraphQL
  member normalize a decode failure into the decode kind with the schema
  error carried structurally.
- **Statics cover every hand-construction site**, so a consumer test that
  used to build an error by hand is a one-liner.
- **A REST error keeps no wire throwable.** `fromResponse` builds the error
  from the status, headers and body alone and keeps no `cause`; a transport
  failure keeps only the credential-free `GitHubTransportError` (a reason tag and
  a fixed message) and has no status. `GitHubError.fromOctokit` went with
  octokit's runtime ([owning the REST transport](../decisions/github-owns-its-rest-transport.md)).
- **A kept GraphQL cause is a credential-free copy.**
  `errorFromThrowable`, published by `GraphQL`, reads the classification facts off the
  throwable, then keeps only `internal/scrub.ts`'s copy as `cause`: the
  prototype, `name`, `message`, `status`, the method, the URL and headers
  through `@effected/crypto`'s `HttpRedaction`, and the top-level primitives
  of the response body (`message`, `documentation_url`); it drops bodies,
  options, `set-cookie`, partial GraphQL `data` and nested `errors` (already
  read into `errors`). A throwable with no `request`, `response` or
  `headers` field is kept by identity. `GitHubAppError` needs no scrub of its
  own: its causes are a `GitHubError` (already scrubbed), a `JwtError`, or a
  token-payload `SchemaError`, whose issue tree holds only the failing field,
  never the token.

The GraphQL error keeps a structured errors list, because it is the one
structured field a consumer reads and because GraphQL genuinely returns a
list, and its operation field names the document rather than a literal
string standing in for every call. The App error's `kind` distinguishes
JWT, token, revoke, identity and installation failures — the JWT arm
carries any `JwtError` from signing (an unreadable PEM, an RSA key under
2048 bits, a runtime without WebCrypto) as a typed failure rather than a
defect. PKCS#1 keys, which is what GitHub hands you, and PKCS#8 keys both
sign on every runtime: the signer wraps PKCS#1 to PKCS#8 in-process.

## One retry policy, driven by GitHub's own headers

There is one retry policy and no rate-limit subsystem. Several policies —
one of which inevitably lacks a predicate and retries permission denials —
stack on each other unpredictably, and a rate-limit gate resolved through
an optional-service lookup would degrade the whole feature silently when
nobody provides it.

- **The policy is wired once, in the client layer**, so every resource
  inherits it and no resource retries on its own.
- **Only transport and rate-limited failures retry.** There is no path on
  which a permission denial is retried.
- **`retry-after` is seconds or an HTTP date.** `internal/headers.ts` reads a
  number itself, because core's `Headers.parseRetryAfter` refuses forms the kit
  takes (a fraction, an exponent), and hands everything else to core. A date is
  measured from the Effect `Clock`. One at or before now is no advice, because a
  runner whose clock is ahead of GitHub's would otherwise retry with no pause:
  the rate-limit reset is read next, and then the computed backoff applies. A
  reset at or before now is no advice for the same reason. A number of zero
  stays a wait of zero. A 403 with either form, or with a spent budget and its
  reset, is rate-limited, not unauthorized, a past date or reset included.
- **A server-advised delay wins over the computed backoff**, unless it
  exceeds a ceiling — in which case the error is re-failed rather than
  slept through, because a long rate-limit reset must surface as a failure
  rather than a hang. Otherwise, full jitter over an exponential bound.
- **The schedule is built with the metadata-carrying step constructor**,
  whose step receives the failure being retried — the native construct for
  "the delay depends on the failure", so no hand-rolled recursive retry
  loop is needed.

`RetryPolicy` (`packages/github/src/RetryPolicy.ts`) imports no error class and
no other module of the package: it declares a structural shape —
retryable, plus an optional advised delay — so one policy serves both the
REST and the GraphQL error, and every policy decision is testable against a
two-field literal.

**Rate-limit headers stay, as an observable value rather than a shared
cell.** The client parses them off every response into a ref held inside
the layer's own closure, surfaced as one effect-valued member on the client
shape: mockable from a partial record, observable in tests, impossible to
forget to provide and impossible to desynchronize from the client that
writes it.

**No proactive throttling.** A gate would duplicate what the reactive path
handles correctly: GitHub answers an exhausted budget with a status plus
reset headers, which classifies as rate-limited and gets the server-advised
delay. A consumer that wants to pace itself has the snapshot and can build
a gate.

**No dependency edge to `@effected/commands`' retry vocabulary.** That
module classifies a subprocess failure over a subprocess transport; this
one classifies an HTTP failure over HTTP. What the two packages share is a
convention — each owns "which of my failures are transient", exposes it,
and lets the caller compose the retry.
