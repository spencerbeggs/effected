---
type: Decision
title: "@effected/github sends every request through the application's HttpClient"
description: The github package has one transport, the application's Effect HttpClient required in R, which the package's own REST transport sends over through sendOver; the fetch options are gone, and the HTTP metrics count in one place.
status: draft
tags:
  - architecture
  - observability
  - github
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-04T00:00:00Z"
  - id: http-ts
    resource: ../../packages/github/src/internal/http.ts
  - id: transport-ts
    resource: ../../packages/github/src/internal/transport.ts
  - id: user-auth
    resource: ../../packages/github/src/GitHubUserAuth.ts
  - id: fixtures
    resource: ../../packages/github/__test__/fixtures.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T10:29:44Z
x-okfit-integrity:
  generated:
    body: b2dafad0f2e9454c
---

# @effected/github sends every request through the application's HttpClient

## Context

The kit's outbound HTTP metrics (`effected.<segment>.http.*`) count at one
wrapper around an Effect `HttpClient` in `s3`, `npm`, `jwt` and `runtimes`.
`@effected/github` sent through raw `fetch` in two places: octokit's
transport (octokit was then the REST runtime) and `GitHubUserAuth`'s OAuth calls, each with its own `fetch`
option, so each needed its own hand-wrapped counting site. The repository
owner chose to move the package onto `HttpClient` in the telemetry branch
rather than keep two raw-`fetch` paths.[^owner-ruling]

## Decision

- Every live layer (`GitHubClient.layerFromToken` and `layerFromConfig`,
  the `GitHubApp` layers, `GitHubUserAuth.layer`, and `github-actions`'
  `GitHubToken.clientLayer` and `Checkout.layer`) requires
  `HttpClient.HttpClient` in `R`. The `fetch` options on
  `GitHubClient.Options`, `GitHubApp.Options`, `GitHubUserAuth.Options` and
  `ClientLayerOptions` are removed.
- `src/internal/http.ts` is the one transport. `githubClient` wraps the
  application's client: it turns trace propagation off (so the wire bytes
  match what a bare `fetch` sent), reads each attempt's body whole inside
  the metrics region, and turns a status-filtered failure that carries a
  response back into that response, so classification is
  unchanged.[^http-ts]
- The REST transport sends over `sendOver`, an Effect send function over
  that client: one text or byte body out, redirects followed, the whole body
  read back, run in the calling fiber (span parent, `TestClock`, metric
  registry). It first sent octokit over a `fetch` adapter built on the
  client; [owning the REST transport](github-owns-its-rest-transport.md)
  replaced octokit and the adapter with it.[^transport-ts]
- `GitHubUserAuth` sends through the same wrapped client directly, and a
  network failure keeps only a `GitHubTransportError` with the client error's
  reason tag and a fixed message.[^user-auth]

## Alternatives rejected

- **Keep raw `fetch` and count each path by hand.** Two transports, two
  instrument sites and two `fetch` options to keep credential-safe; the
  user-auth path was counted that way briefly before this decision
  replaced it.
- **Turn off core's HTTP client span in this package.** `s3`, `npm`, `jwt`
  and `runtimes` already emit it because they use `HttpClient`; silencing
  it in one package would be inconsistent, and the application can turn it
  off everywhere with `HttpClient.TracerDisabledWhen`.[^owner-ruling]

## Consequences

- A breaking change to `R` and to the option types: a minor bump with an
  upgrade-ledger entry. An action needs no new wiring, because
  `ActionRuntime.layer` already provides `FetchHttpClient.layer`.
- **Redirects.** A fetch-backed client follows redirects itself, so one
  request is one counted attempt. With a client that does not,
  `HttpClient.followRedirects` follows them, dropping `authorization` and
  cookies on a hop to another origin, and each hop counts as an attempt.
  `WorkflowArtifact.download` is the exception: it must read the redirect
  itself, so it asks `fetch` for `redirect: "manual"` through
  `FetchHttpClient.RequestInit` and refuses a client that followed it anyway.
- **Abort.** Interrupting the calling fiber interrupts the attempt, and
  core aborts the request in the headers or the body read alike; an
  attempt cut off that way counts as `cancelled`.
- **Bodies are buffered.** The transport reads whole bodies, and sends only a
  text or byte body; any other body is refused before anything is sent.
- **What the application's client must be.** A plain client: no base URL,
  no credential and no retries of its own, since the package retries by
  its own rate-limit-aware policy. Trace propagation and status filtering
  are neutralised; the rest is documented, not enforceable.
- **`http.duration` means more here.** Because the body is read inside the
  counted region, `effected.github.http.duration` runs from sending the
  request until its whole body is read, and an attempt cancelled mid-body
  counts as `cancelled`. The other packages in the family (`github-actions`,
  `jwt`, `npm`, `runtimes`, `s3`) time an attempt only until its response
  headers arrive, so a cancel during their body read is already counted by
  its status class. They also differ on failures: here only a status error
  counts by its status, and any other failure carrying a response counts as
  `error`; the others count any failure that carries a response by that
  response's status.[^http-ts] Both rules are `@effected/http`'s: this
  transport uses `HttpMetrics.instrumentWithBody`, the others
  `HttpMetrics.instrument` (see
  [outbound HTTP helpers live in `@effected/http`](outbound-http-helpers-in-http.md)).
- Each attempt also emits core's HTTP client span under the package's own
  span, except where the exchange itself is a credential. The two requests of
  `WorkflowArtifact.download` have none: their spans would end with a response
  or an error that holds a signed address, and redacting the `location`
  attribute does not reach that exit. Neither do `GitHubApp.token` and
  `GitHubApp.revoke`, nor any `GitHubUserAuth` request, whose response holds the
  minted tokens or whose request holds the client secret or the token it
  revokes. The operation's own span still times each one.
- A transport failure's message is fixed text, not the platform's cause
  message: a deliberate diagnostic loss, for credential safety.
- Tests drive the real path through core's `FetchHttpClient.layer` over a
  scripted `fetch`.[^fixtures]

[^owner-ruling]: conversation with the repository owner, 2026-12-04 — move
    `packages/github` onto Effect's `HttpClient` in the telemetry branch,
    and keep core's HTTP client span.
[^http-ts]: `packages/github/src/internal/http.ts` — `githubClient`,
    `sendOver` and `GitHubTransportError`.
[^transport-ts]: `packages/github/src/internal/transport.ts` — the transport
    options and `exchange`, which sends through `sendOver`.
[^user-auth]: `packages/github/src/GitHubUserAuth.ts` — `send` and the
    layer's TSDoc on the client it expects.
[^fixtures]: `packages/github/__test__/fixtures.ts` — `fetchClient`.
