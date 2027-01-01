---
type: Module
title: runtimes
description: "Resolves semver-compatible Node.js, Bun and Deno versions from live release feeds, with a bundled offline snapshot as fallback, and in a module that loads no resolver maps a release and a host to its download URL and archive layout."
status: stable
x-okfit-kind: package
resource: ../../packages/runtimes
tags:
  - architecture
  - bundle
generated:
  by: "okfit/claude-code"
  at: 2027-01-01T05:01:26Z
x-okfit-integrity:
  generated:
    body: 82709e5cf7798eea
---

# runtimes

## Purpose

`@effected/runtimes` resolves semver-compatible versions of Node.js, Bun
and Deno from live release feeds, falling back to a bundled offline
snapshot. Three resolver services (`NodeResolver`, `BunResolver`,
`DenoResolver`), each exposing three cache strategies, sit over one
parameterized internal engine. Two more modules serve an installer:
`RuntimeDistribution`, which is pure, answers where a resolved release is
downloaded from (see [the distribution module](#the-distribution-module)),
and `RuntimeChecksum` fetches the publisher's SHA-256 for that download (see
[the checksum module](#the-checksum-module)). Both are on the root and on
subpaths of their own names, and neither reaches a resolver.

The library and its CLI live in different repositories, deliberately. A
`runtime-resolver` binary ships from the external `runtime-resolver`
repository against the published `@effected/runtimes`; nothing in this
workspace builds it. A CLI needs `@effect/platform-node`, an
external dependency, and keeping the binary out is what keeps that
dependency out of this library's own consumers — the library reaches the
consuming applications, the binary does not.

## Dependencies and IO

IO goes entirely through `effect`-core abstractions; the
consumer provides the platform layer at the edge. `peerDependencies` is
`effect` alone; `dependencies` is `@effected/semver`
(`packages/runtimes/package.json`), for all version math, and
`@effected/crypto`, whose pure `HttpRedaction` scrubs the GitHub token out
of the `HttpClientError` a `NetworkError` or `ResponseParseError` keeps as
its `cause` and whose `Sha256Hex.Sha256Hex` validates and lowers every digest the
checksum module reads, and [`@effected/http`](http.md), whose
`ResponseBody.readLimitedText` reads a checksum file under its byte cap, and
[`@effected/telemetry`](telemetry.md), which depends on `effect` alone.
All four are kit packages with no external runtime dependency of their
own, and that constraint is the whole reason the CLI lives in a separate
repository.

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

Each concept file is one module, published as a namespace on the root and on a
subpath of its own name, as [the module shape](../conventions/module-shape.md)
says. A module's service or class carries the module's name
(`NodeResolver.NodeResolver`), and its layers and functions are exports beside
it. The class identifiers, service keys and span names predate the member
names and did not change with them.

Public concept modules under `src/`: the three resolvers
(`NodeResolver.ts`, `BunResolver.ts`, `DenoResolver.ts`), plus
`ResolvedVersions.ts`, `GitHubAuth.ts`, `GitHubReleaseFeed.ts`,
`NodeSchedule.ts` and `NodeRelease.ts`, over an `internal/` engine. The four
transport errors every feed fetch reports through are declared in
`internal/httpErrors.ts`, whose `mapHttpFailure` is the only code that builds
them, for the GitHub client and the nodejs.org fetchers alike;
`GitHubReleaseFeed.ts` re-exports them. `internal/resolvedVersions.ts` and
`internal/nodeRelease.ts` hold what the pipeline and the feeds build, for
`ResolvedVersions.ts` and `NodeRelease.ts` to re-export. `JsRuntime.ts` holds
the runtime names (`node`, `bun`, `deno`) alone, so a module that needs
only the name, the distribution tables among them, does not pull in the
resolution model and the Node schedule behind it.

The strategy collapse is the layout's centerpiece: `internal/strategy.ts`
is parameterized once, so the three public resolver files expose the
strategies as named layer constants rather than each owning a
hand-written cache-and-fetcher stack. `internal/githubRuntime.ts` is the
shared Bun/Deno layer builder — the two are the same resolver pointed at
a different repository — and `internal/resolve.ts` is the single
filter/group/rank/package pipeline. `NodeRelease.ts` and `NodeSchedule.ts`
stay split for Node alone, because the schedule is a separate concept
with its own lifecycle model and Node's release carries an extra field.

`RuntimeDistribution.ts` is the distribution concept and
`RuntimeChecksum.ts` the checksum helper. The package had a `./distribution`
and a `./checksum` entry for them, to keep the resolvers and the bundled
snapshots out of an action's bundle. A subpath for each module does that, and
a bundler drops the rest of the root too; only code that runs unbundled loads
the snapshots when it imports the root.

`internal/defaults/` holds the three generated offline snapshots — see
[the bundled defaults data model](../models/runtimes-bundled-defaults.md)
and [regenerating the bundled defaults](../runbooks/regenerate-runtimes-bundled-defaults.md).

## The distribution module

`RuntimeDistribution` maps a release and a host to what a tool
installer needs: `{ version, os, arch }` in, `{ url, format, subdirectory?,
binary }` out, the fields `ToolInstaller.provisionArchive` in
[`github-actions`](github-actions.md) takes, so the answer spreads into it
beside `tool` and `version`. `RuntimeDistribution.nodeResult`, `bunResult`,
`denoResult` and `resolveResult` are synchronous and answer a `Result`;
`RuntimeDistribution.resolve` is the same lookup as an `Effect`, in the span
`effected.runtimes.RuntimeDistribution.resolve`. The answer also carries
an optional `checksum`, a `RuntimeDistribution.ChecksumSource` (`{ url, name }`): the
publisher's checksum file and the archive's entry in it. It is a location,
not a digest. The tables' `*_CHECKSUMS` spans say which releases publish one:
Node.js's `SHASUMS256.txt` and Bun's `SHASUMS256.txt` release asset for
every covered release, and Deno's `<archive>.zip.sha256sum` asset from
`2.0.1`, so a Deno release before that has no `checksum` key (1.x
publishes none, and 2.0.0's `.sha256sum` assets hash the executable, not
the zip). The host vocabulary is
Node's own `process.platform` and `process.arch` spelling (`Os`,
`Arch`), and `hostFromProcess` and `hostFromRunner`
(from `RUNNER_OS` and `RUNNER_ARCH`) narrow onto it, each answering an
`Option`. It is pure: no IO, no clock and no release data, only the
publishers' layouts as tables.

A host a runtime does not publish for at that version is a typed
`UnsupportedHostError`, never a guessed URL, so Node.js's macOS x64
tarball, which ends with `26.x`, is refused from 27 on. The one fallback is
emulation (#1675, owner ruling "fall back in the table"): an arm64 Windows
or macOS host with no native build at that version answers the x64 build,
which Windows 11's emulation and Rosetta 2 run, with `emulated: true`
(`EMULATED_BY` in `RuntimeDistribution.ts`, one rule for all three
runtimes: Windows on ARM before Node.js 19.9.0, Bun 1.3.10 and Deno 2.6.8,
Apple silicon before Deno 1.6.0). A native answer has no `emulated` key,
never `false`. Linux on ARM has no emulation layer, and a host whose x64
build is missing too (Bun on Windows before 1.1.0) is still refused.
A version below the tables' floor (Node.js 16.0.0, Bun 1.0.0, Deno 1.0.0)
is an `UnsupportedVersionError` (`below-minimum`), and so is a prerelease
the publisher does not carry (`prerelease`), with a message saying where
such builds live instead. Node.js's `alpha` prereleases, which `/dist`
publishes, resolve, and a prerelease carries the targets of the release it
precedes; every other Node.js prerelease (release candidates, nightlies,
V8-canary builds) is refused. Bun and Deno publish no prerelease release
from 1.0.0 on, so every Bun or Deno prerelease is refused. How a major
with only prereleases published is described (by what its alpha builds
carry) is a comment on the Node.js table. `RuntimeDistributionError` is the union with
`@effected/semver`'s `InvalidVersionError`. Bun's standard build is the one
chosen: no `-baseline`, `-musl` or `-android` variant.

**The module never imports the resolvers.** It goes into GitHub Action
bundles that need download URLs only, so it reaches no resolver, no HTTP
client and no bundled snapshot. A module-isolation test in
`__test__/RuntimeDistribution.test.ts` walks every relative import from
`src/RuntimeDistribution.ts` and pins the exact files it reaches
(`RuntimeDistribution.ts`, `JsRuntime.ts` and `internal/telemetry.ts`) and that
its only packages are `effect`, `@effected/semver` and `@effected/telemetry`;
an import that reaches a resolver fails it. The built-package test walks the
built files the same way.

## The checksum module

`RuntimeChecksum` is the effectful half of a runtime digest.
`RuntimeChecksum.sha256(distribution, options?)` needs `HttpClient` alone.
It fetches the file a distribution's `checksum` names and answers the
archive's digest as `@effected/crypto`'s branded `Sha256Hex.Sha256Hex` (64 lowercase
hex digits), ready for `ToolInstaller.provisionArchive`'s `sha256`. It
reads two forms: `sha256sum` lines (`<hex>  <name>`, or one bare `<hex>`
as a per-archive file's only entry), and the PowerShell
`Get-FileHash | Format-List` block that Deno's Windows assets are, whose
`Path` must end in the entry's name. Every digest, in either form, goes
through `Sha256Hex.Sha256Hex`: either case is accepted and lowered, as at every kit
site that reads a SHA-256 (#1700). The line regex checks only a line's
shape.

Three outcomes are kept apart, so a caller can fall back on a fetch failure
without ever mistaking it for absence:

- **`Option.none()`, with no request**, when the distribution has no
  `checksum`.
- **`ChecksumFetchError`** (`network`, `timeout`, `status` or
  `too-large`) when the file could not be fetched.
- **`ChecksumFileError`** (`malformed` with a `line`, `missing`, or
  `ambiguous`) when it arrived and does not name exactly one valid digest
  for the archive. Two entries for it are refused even when they agree. A
  file that is not valid UTF-8 is `malformed` with no `line`, and is not
  retried.

The bounds are part of the contract and are exports of the module.
`timeout` is 10 seconds per attempt, response and body together.
`MAX_BYTES` is 64 KiB, about twenty times the largest file published: the
body is read through `ResponseBody.readLimitedText` from `@effected/http`,
so a declared `content-length` over it fails before the read and the body
stream stops at the chunk that crosses it; both map to `too-large`. A
network failure, a timeout, a `5xx` or a `429` is retried `RETRIES` (2)
times, backing off from 500 ms, so the worst case is about 32 seconds. Any
other status, an oversized body and a malformed file fail at once.

A caller can tighten the first two per call (#1706): `options.timeout` (a
`Duration.Input`) and `options.retries` (a whole number, `0` for one
attempt) default to those exports, and a timeout still fails as a
`ChecksumFetchError` with `reason: "timeout"`. `MAX_BYTES` takes no option.
A timeout that is not a finite, positive duration, or a `retries` that is
not a whole number of 0 or more, is a defect naming the option, raised
before any request, as the resolvers' numeric bounds are. Because the
timeout varies, the error's message no longer names a duration.

The parameter is structural (`RuntimeChecksum.Subject`, an optional
`Location` as `checksum`), so the module reaches no distribution
table and names no type of another module. The same module-isolation test
pins its files (`RuntimeChecksum.ts`, `internal/metrics.ts` and
`internal/shownUrl.ts`) and packages (`effect`, `effect/http`,
`@effected/crypto` and `@effected/http`).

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
- [GitHubReleaseFeed is honestly scoped](../decisions/runtimes-githubclient-honestly-scoped.md)

## Observability

Named `Effect.fn` spans on each service's public fallible methods,
uniformly, with span annotations carrying stable identifiers only — no
payloads, no tokens. Warnings fire on the auto strategy's snapshot
fallback and on ambiguous credentials; nothing else logs.
`RuntimeDistribution.resolve` is the distribution module's one span; its
`Result` functions carry none. `RuntimeChecksum.sha256` is the checksum
module's one span, `effected.runtimes.RuntimeChecksum.sha256`, and its
requests count in the same HTTP metrics as the feeds', each retry
included, with no trace context sent to the publisher. The live
feeds' requests count in `effected.runtimes.http.requests`,
`effected.runtimes.http.duration` and `effected.runtimes.http.retries`
(`src/internal/metrics.ts`'s `outboundClient`, `@effected/http`'s
`HttpMetrics.instrument` over `HttpTracing.withoutPropagation`, timed until
the response headers arrive); the cache is not instrumented. No exporter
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
definitionally a rate limit. A checksum file is bounded too, by a
per-attempt timeout and a body cap counted as it arrives, and every line
of it must parse: no unknown line is skipped, and two entries for one
archive are refused.

## Testing

Suites in `__test__/`, organized by seam: the fetch reference is a
`Context.Reference`, so a group runs the **real** HTTP stack against
canned responses, exercising request construction, status mapping and
schema decoding; `Layer.mock` stands in for `GitHubReleaseFeed` in resolver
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
