---
type: Decision
title: "@effected/github owns its REST transport"
description: "@effected/github expands routes, sends requests and walks Link-header pages with its own code over the application's HttpClient; @octokit/core and @octokit/plugin-paginate-rest are test oracles, @octokit/types stays for route-keyed typing only, and the reachability suite asserts no @octokit/* module is reachable at runtime."
status: draft
x-okfit-supersedes: github-owns-octokit-runtime.md
generated:
  by: okfit/claude-code
  at: 2026-12-22T20:29:44Z
tags:
  - architecture
  - bundle
  - deps
sources:
  - id: issue-1638
    resource: https://github.com/spencerbeggs/effected/issues/1638
    title: "github: replace octokit's runtime with kit code over HttpClient"
  - id: endpoint
    resource: ../../packages/github/src/internal/endpoint.ts
  - id: transport
    resource: ../../packages/github/src/internal/transport.ts
  - id: parity
    resource: ../../packages/github/__test__/endpoint.test.ts
  - id: reachability
    resource: ../../packages/github/__test__/reachability.test.ts
x-okfit-integrity:
  generated:
    body: d72cdbd80a28eae9
  verified:
    by: human:spencer
    at: 2026-12-14T19:26:42Z
    content: ff7a33781e0bebcf
verified:
  - by: human:spencer
    at: 2026-12-14T19:26:42Z
---

# @effected/github owns its REST transport

## Context

`@effected/github` sent every REST and GraphQL call through `@octokit/core`
and walked pages with `@octokit/plugin-paginate-rest`, adapted onto the
application's `HttpClient` by a `fetch` shim ([the HttpClient
transport](github-httpclient-transport.md)). By then octokit did four
things for the package: expand a route template, merge default headers,
read the answer, and follow a `Link` header. Everything else — retry,
classification, host confinement, token scrubbing, telemetry — was already
the package's own, wrapped around octokit. The runtime cost a token-only
consumer eight `@octokit/*` modules and seven transitive ones
(`before-after-hook`, `content-type`, `json-with-bigint`,
`universal-user-agent`), about 54 kB of a one-import bundle, plus a
`fetch` adapter whose only job was to speak octokit's dialect.

## Decision

The package owns the four jobs:

- **Route expansion** is `internal/endpoint.ts`, a port of
  `@octokit/endpoint` 11 (merge, parse, the RFC 6570 template expansion and
  its percent-encoding, the `q` rule). `__test__/endpoint.test.ts` compares
  it with the real `@octokit/endpoint` over every route literal under
  `src/` (scraped, so a new route is covered the day it is written) and
  over the template forms and parameter shapes routes can carry.
- **The request call** is `internal/transport.ts`: the same default headers
  (`accept: application/vnd.github.v3+json`, `x-github-api-version`, the
  JSON content type) with the package's own user agent, the same body
  serialisation and the same answer reading, sent through `sendOver` in
  `internal/http.ts` over the application's `HttpClient`. A failed answer is
  classified only by `GitHubError.fromResponse`; `fromOctokit` is gone.
- **The `Link`-header walk** is the transport's `pageSource`, over core's
  `Headers.parseLink`: the envelope normalisation, the comparison
  continuation and the empty-repository 409 of the paginate plugin. The
  fixture double and the live client still feed the one `paginate` engine
  in `Rest.ts`, and every followed `Link` is checked against the configured
  origin before the token is sent.
- **The paginating-route map** is a generated, committed interface
  (`internal/paginatingRoutes.ts`, from `@octokit/openapi-types`, by
  `lib/scripts/generate-paginating-routes.ts`); `__test__/paginatingRoutes.test.ts`
  fails on drift and checks it against the plugin's map. It was generated from
  the plugin at first; the plugin trails the description, so it missed new
  routes and kept retired ones.

`@octokit/types` stays a dependency: it is the route-keyed `Endpoints` map
the typed surface turns on, and it ships no JavaScript. `@octokit/core`,
`@octokit/endpoint` and `@octokit/plugin-paginate-rest` are
`devDependencies`, as `tweetnacl` is for the sealed box: an oracle a test
compares against, never a runtime import. The tier stays integrated: the
package still owns GitHub's semantics and the sealed box (see [the
superseded decision](github-owns-octokit-runtime.md) for why those live
here rather than in consumers).

## Alternatives rejected

- **Keep octokit behind the `fetch` adapter.** It worked, but every
  property the package actually guarantees was already implemented around
  it, and the adapter existed only to translate between two HTTP models.
- **Core's `UrlParams` for the query string.** Its encoding differs from
  octokit's (`+` in `q`, the reserved set), and GitHub's search syntax is
  sensitive to exactly that; parity is pinned to octokit's bytes instead.
- **Drop the oracle once the port passes.** A port with no oracle drifts
  silently on the next encoding fix; the oracle costs a devDependency.

## Consequences

`__test__/reachability.test.ts` asserts that no `src/` module imports an
`@octokit/*` package at runtime, that the walk from `GitHubClient.ts` (the
graph of a one-import bundle of `GitHubClient.layerFromToken`) reaches none,
and that the three runtime packages are devDependencies only, each with a
positive control. A one-import bundle of `GitHubClient.layerFromToken`
measured 938,715 B before the change and 891,567 B after, with no
`@octokit/*` module in it (see [the module](../modules/github.md#bundle-reachability)).

The wire did not move: a before/after capture of 26 scenarios matched on
method, URL, body and every header except the user agent, which is now
`@effected/github` with a configured `userAgent` prepended. Error reasons
are now the body's `message` (or `HTTP <status>`) without octokit's
documentation-URL suffix, and a transport failure is `kind: "transport"`
with no status.
