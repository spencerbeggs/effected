---
type: Module
title: runtimes
description: "Resolves semver-compatible Node.js, Bun and Deno versions from live release feeds, with a bundled offline snapshot as fallback, and on a separate ./distribution subpath maps a release and a host to its download URL and archive layout."
status: stable
x-okfit-kind: package
resource: ../../packages/runtimes
tags:
  - architecture
  - bundle
generated:
  by: "okfit/claude-code"
  at: 2026-12-09T19:44:24Z
x-okfit-integrity:
  generated:
    body: 74ae6ec0819b99c2
---

# runtimes

## Purpose

`@effected/runtimes` resolves semver-compatible versions of Node.js, Bun
and Deno from live release feeds, falling back to a bundled offline
snapshot. Three resolver services (`NodeResolver`, `BunResolver`,
`DenoResolver`), each exposing three cache strategies, sit over one
parameterized internal engine. A second, pure entry,
`@effected/runtimes/distribution`, answers where a resolved release is
downloaded from (see [the distribution subpath](#the-distribution-subpath)).

The library and its CLI live in different repositories, deliberately. A
`runtime-resolver` binary ships from the external `runtime-resolver`
repository against the published `@effected/runtimes`; nothing in this
workspace builds it. A CLI needs `@effect/platform-node`, an
integrated-tier dependency, and keeping the binary out is what keeps that
dependency out of this library's own consumers — the library reaches the
consuming applications, the binary does not.

## Tier and dependencies

Boundary tier. IO goes entirely through `effect`-core abstractions; the
consumer provides the platform layer at the edge. `peerDependencies` is
`effect` alone; `dependencies` is `@effected/semver`
(`packages/runtimes/package.json`), for all version math, and
`@effected/crypto`, whose pure `HttpRedaction` scrubs the GitHub token out
of the `HttpClientError` a `NetworkError` or `ResponseParseError` keeps as
its `cause`. Both are kit packages with no external runtime dependency of
their own, and that constraint is the whole reason the CLI lives in a
separate repository.

The version math uses `@effected/semver`'s `SemVer` and `Range`
**directly**, not its `VersionCache` service: `VersionCache` is a
singleton `Context.Service`, and this package needs three independent
indices — Node, Bun, Deno — live at once, which a singleton cannot
provide without three tags.

## HTTP over core, no Octokit

All network access goes through `HttpClient` from `effect/http`,
with the consumer providing a fetch-backed layer at the edge that has no
requirements of its own. See
[HTTP over core, no Octokit](../decisions/runtimes-http-over-core-no-octokit.md).

## Module layout

Public concept modules under `src/`: the three resolvers
(`NodeResolver.ts`, `BunResolver.ts`, `DenoResolver.ts`), plus
`ResolvedVersions.ts`, `GitHub.ts`, `NodeSchedule.ts` and
`NodeRelease.ts`, over an `internal/` engine. `Runtime.ts` holds the
`Runtime` vocabulary (`node`, `bun`, `deno`) alone, so a module that needs
only the name, the distribution tables among them, does not pull in the
resolution model and the Node schedule behind it; both entries export it.

The strategy collapse is the layout's centerpiece: `internal/strategy.ts`
is parameterized once, so the three public resolver files expose the
strategies as named layer constants rather than each owning a
hand-written cache-and-fetcher stack. `internal/githubRuntime.ts` is the
shared Bun/Deno layer builder — the two are the same resolver pointed at
a different repository — and `internal/resolve.ts` is the single
filter/group/rank/package pipeline. `NodeRelease.ts` and `NodeSchedule.ts`
stay split for Node alone, because the schedule is a separate concept
with its own lifecycle model and Node's release carries an extra field.

`RuntimeDistribution.ts` is the distribution concept, reached only through
`src/distribution.ts`, the `./distribution` subpath's entry; the root
`src/index.ts` does not export it.

`internal/defaults/` holds the three generated offline snapshots — see
[the bundled defaults data model](../models/runtimes-bundled-defaults.md)
and [regenerating the bundled defaults](../runbooks/regenerate-runtimes-bundled-defaults.md).

## The distribution subpath

`@effected/runtimes/distribution` maps a release and a host to what a tool
installer needs: `{ version, os, arch }` in, `{ url, format, subdirectory?,
binary }` out, the fields `ToolInstaller.provisionArchive` in
[`github-actions`](github-actions.md) takes, so the answer spreads into it
beside `tool` and `version`. `RuntimeDistribution.nodeResult`, `bunResult`,
`denoResult` and `resolveResult` are synchronous and answer a `Result`;
`RuntimeDistribution.resolve` is the same lookup as an `Effect`, in the span
`effected.runtimes.RuntimeDistribution.resolve`. The host vocabulary is
Node's own `process.platform` and `process.arch` spelling (`RuntimeOs`,
`RuntimeArch`), and `RuntimeHost.fromProcess` and `RuntimeHost.fromRunner`
(from `RUNNER_OS` and `RUNNER_ARCH`) narrow onto it, each answering an
`Option`. It is pure: no IO, no clock and no release data, only the
publishers' layouts as tables.

A host a runtime does not publish for at that version is a typed
`UnsupportedHostError`, never a guessed URL, and no fallback is chosen (a
Windows on ARM host that wants the x64 build asks for `arch: "x64"`), so
Node.js's macOS x64 tarball, which ends with `26.x`, is refused from 27 on.
A version below the tables' floor (Node.js 16.0.0, Bun 1.0.0, Deno 1.0.0)
is an `UnsupportedVersionError` (`below-minimum`), and so is a prerelease
the publisher does not carry (`prerelease`), with a message saying where
such builds live instead. Node.js's `alpha` prereleases, which `/dist`
publishes, resolve, and a prerelease carries the targets of the release it
precedes; every other Node.js prerelease (release candidates, nightlies,
V8-canary builds) is refused. Bun and Deno publish no prerelease release
from 1.0.0 on, so every Bun or Deno prerelease is refused. How a major
with only prereleases published is described (by what its alpha builds
carry) is a comment on the Node.js table. `DistributionError` is the union with
`@effected/semver`'s `InvalidVersionError`. Bun's standard build is the one
chosen: no `-baseline`, `-musl` or `-android` variant.

**The subpath never imports the resolvers.** It goes into GitHub Action
bundles that need download URLs only, so it reaches no resolver, no HTTP
client and no bundled snapshot. A module-isolation test in
`__test__/RuntimeDistribution.test.ts` walks every relative import from
`src/distribution.ts` and pins the exact files it reaches (`distribution.ts`,
`Runtime.ts`, `RuntimeDistribution.ts` and `internal/telemetry.ts`) and that
its only packages are `effect` and `@effected/semver`; an import that reaches a
resolver fails it.

## Cache-strategy-as-layer

See [cache-strategy-as-layer](../decisions/cache-strategy-as-layer.md) —
the package's signature DX and the shape most worth not breaking.

Population is lazy and gated by `internal/once.ts`, which is core's
`Effect.cachedWithTTL` with an exit-keyed time-to-live: a success is
memoized for the layer's lifetime, a failure is retried by the next
`resolve`. Concurrent resolves share one in-flight population and its
outcome, so a failed `layerFresh` fetch fails every resolve waiting on it.

## Design decisions

- [Provenance lives in the engine state](../decisions/runtimes-provenance-in-engine-state.md)
- [The Node schedule is keyed by release line, not by major](../decisions/runtimes-node-schedule-by-release-line.md)
- [Concurrency-safe index](../decisions/runtimes-concurrency-safe-index.md)
- [Wall-clock time via Clock](../decisions/runtimes-wall-clock-via-clock.md)
- [The error ladder](../decisions/runtimes-error-ladder.md)
- [Config, not process.env](../decisions/runtimes-config-not-process-env.md)
- [GitHubClient is honestly scoped](../decisions/runtimes-githubclient-honestly-scoped.md)

## Observability

Named `Effect.fn` spans on each service's public fallible methods,
uniformly, with span annotations carrying stable identifiers only — no
payloads, no tokens. Warnings fire on the auto strategy's snapshot
fallback and on ambiguous credentials; nothing else logs.
`RuntimeDistribution.resolve` is the distribution subpath's one span; its
`Result` functions carry none. The live
feeds' requests count in `effected.runtimes.http.requests`,
`effected.runtimes.http.duration` and `effected.runtimes.http.retries`
(`src/internal/metrics.ts`); the cache is not instrumented. No exporter
import.

## Hardening

The engine consumes untrusted JSON from three network feeds, with no
recursion over that input, so the depth-guard family does not apply. What
does apply, all of it about a remote server driving a local loop:
malformed feed payloads fail typed, never as a defect; pagination is
bounded by a hard page ceiling in `internal/limits.ts` above whatever the
caller asks for; numeric bounds are integer-guarded and die as defects
(`Number.isInteger` explicitly, never a bare `< 1`, since every relational
comparison against `NaN` is `false`); a server-supplied `retry-after` is
capped before it becomes a sleep, and a negative value is discarded in
favour of the exponential schedule; and a `403` is classified from status
and headers — the remaining-quota header for the primary rate limit,
`retry-after` for the secondary — never from body-message inspection,
so a `403` with neither stays an unretried transport error and a `429` is
definitionally a rate limit.

## Testing

Suites in `__test__/`, organized by seam: the fetch reference is a
`Context.Reference`, so a group runs the **real** HTTP stack against
canned responses, exercising request construction, status mapping and
schema decoding; `Layer.mock` stands in for the GitHub client in resolver
tests that do not care about transport; a swapped `ConfigProvider` drives
the auth precedence tests; and `TestClock` drives the rate-limit retry
delays. Deno has no suite of its own — it and Bun share one builder, so a
separate suite would re-test one code path.

The mutation-prone edges pinned at the seam where they can silently
collapse: provenance per strategy, an invalid range against a no-match,
the dotted `0.x` schedule lines at a reference date where the lines
disagree, an unresolvable requested default against an absent one, and
the `403` classification asserted on call **count** with `retry-after`
asserted on **timing**. Where an error is the claim, the assertion is on
its type — a raw transport error leaking through unwrapped is exactly
what the freshness error exists to catch.

## Build

The bundler's default config carries the narrow `_base` suppression per
[the API-Extractor class-factories gotcha](../gotchas/api-extractor-forgotten-export-on-class-factories.md). Gate:
a cold `pnpm build --filter @effected/runtimes` produces a zero-warning
`dist/prod/issues.json` whose suppressed bucket holds only synthesized
class-factory `_base` symbols.
