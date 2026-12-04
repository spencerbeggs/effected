---
type: Convention
title: Observability standards
description: Kit libraries emit spans, metrics and debug logs through Effect core's primitives under the effected.<pkg> prefix and never export; the application owns the tracer, exporter, sampling and trace level.
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - architecture
  - observability
sources:
  - id: effect-effect
    resource: ../../.repos/effect/packages/effect/src/Effect.ts
  - id: effect-tracer
    resource: ../../.repos/effect/packages/effect/src/Tracer.ts
  - id: effect-metric
    resource: ../../.repos/effect/packages/effect/src/Metric.ts
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-04T00:00:00Z"
generated:
  by: "okfit/claude-code"
  at: 2026-12-04T16:44:38Z
x-okfit-integrity:
  generated:
    body: 18a09703764caaf8
---

# Observability standards

A kit library instruments; an application decides whether any of it is
collected. Libraries call Effect core's primitives directly: there is no
shared telemetry runtime package and no wrapper around `Effect.fn` or
`Effect.withSpan`.[^owner-ruling]

## Responsibility

| Concern | Library | Application |
| :-- | :-- | :-- |
| Spans | Public fallible boundaries, IO boundaries, phases of IO-bearing operations | Root span, business operations |
| Attributes | Low-cardinality facts about the operation | Resource attributes: service name, version, environment |
| Metrics | The families below | Business and SLO metrics |
| Logs | Debug and trace, plus actionable warnings | Level, format, destination |
| Export | Never | Tracer layer, exporter, sampling, trace level |

The exporter enters at the carrier that starts the process: `cli-kit`,
`mcp-kit` and `github-actions`. `kit` and `app` start no process and take
none. Binding a library to one telemetry backend would bind every consumer
to it, whatever the application wants.

## Dependency rule

- Allowed in a library's `src/`: `Effect.fn`, `Effect.withSpan`,
  `Effect.annotateCurrentSpan`, `Effect.annotateLogs`, `Effect.logDebug`,
  `Effect.logTrace`, `Metric.*`, and the types of
  `Tracer`.[^effect-effect][^effect-metric]
- Forbidden in a library's `src/`: any import of `effect/observability`,
  `@effect/opentelemetry` or `@opentelemetry/*`; providing a `Tracer`;
  setting `sampled`; providing `MinimumTraceLevel`.
- The rule is enforced by an import check over `packages/*/src`, not by a
  `package.json` check: `effect/observability` is a subpath of `effect`, so
  no manifest shows it.
- Tests may assert on spans through a capturing tracer from
  `@effected/testing`.

## Span names

- Shape: `effected.<pkg>.<Module>.<operation>`, for example
  `effected.workspaces.WorkspaceDiscovery.listPackages`.
- `<pkg>` is the package directory name. `<Module>` and `<operation>` are
  the code identifiers, verbatim.
- Stutter is accepted where the module shares the package's name:
  `effected.yaml.Yaml.parse`.
- A phase span appends one segment: `effected.bundler.Build.run.emit`.
- Names are static string literals. Variable parts go in attributes.
- The `effected` tool's own names carry their package segment like every
  other: a `cli` command span is `effected.cli.schema.validate`, not
  `effected.schema.validate`.
- Use meaningful operation names (`listPackages`, `parseRange`), never
  `helper`, `run` or `process` on their own.
- The prefix marks the kit boundary. Application code built on the kit
  names its spans `Module.operation`, without it.

The generated span index under
`plugin/skills/effected-packages/references/spans/<pkg>.md` lists every
kit span name, its level and its package's attribute keys; it is the
reference for dashboards and alerts.

## Span levels

- A public boundary span takes the default level, `Info`, which is core's
  `CurrentTraceLevel` default.[^effect-tracer]
- A phase, plugin or other detail span declares `level: "Debug"`. Both
  `Effect.fn(name, options)` and `Effect.withSpan(name, options)` accept it
  through their span options.[^effect-effect][^effect-tracer]
- Verbosity is core's `Tracer.MinimumTraceLevel`. It defaults to `All`, so
  every span is on by default; an application raises the threshold to
  quieten the kit. A span below the threshold is still created, and its
  sampling decision is forced to false.[^effect-tracer] The kit owns no
  verbosity setting of its own.

## Granularity

Gets a span:

- Every public fallible Effect boundary. Coverage is uniform: if one method
  of a service is traced, all are.
- Every IO boundary: file read or write, network call, subprocess, cache
  fall-through.
- Each phase of an IO-bearing operation that can hold a meaningful share of
  its time, at `Debug`.
- Each plugin call, at `Debug`, with the plugin name as an attribute.

Never gets a span:

- A sync `Result` twin, or anything inside a sync engine (see the
  [sync-primitive policy](sync-primitive-policy.md)).
- Per-item work in a loop.
- A pure helper.

One top-level kit call produces no more than about 20 spans, however large
its input. A hot path called thousands of times gets one span around the
batch and a histogram for the per-call figure.

Define a traced operation with `Effect.fn("effected.<pkg>.<Module>.<operation>")(function* () { ... })`
rather than a function returning an anonymous `Effect.gen`, which loses
the tracing structure. Where a boundary wants stack frames and no span
(a pure helper or per-item step), call bare `Effect.fn(body)`, which
captures a stack-frame boundary without creating a span.[^effect-effect]
Use `Effect.fnUntraced` only with a measured overhead justification: it is
rare and low-level, not a default performance optimization.

## Attributes

- Kit keys are `effected.<pkg>.<key>` in snake_case, for example
  `effected.github.issue_number`.
- Where an OpenTelemetry semantic convention covers the fact, use its name
  unprefixed: `http.request.method`, `server.address`,
  `http.response.status_code`, `file.path`, `error.type`.
- Each package declares its keys once, in a typed registry module in its
  own `src/`. Call sites reference the registry, so a typo is a compile
  error. No registry is shared across packages.
- No `effected.package.version` attribute: the span name already carries
  the package.
- On failure, `error.type` is the tagged error's tag.

## Metrics

Define each instrument once, as a module-level constant. Tags come from a
small fixed set, with about 100 combinations per metric at most. Names
follow `effected.<pkg>.<measure>` with a UCUM unit and no unit in the name.
Histograms declare explicit boundaries.[^effect-metric]

| Family | Instruments | Candidate packages |
| :-- | :-- | :-- |
| Outbound HTTP | Request counter by status class, duration histogram, retry counter | `github`, `npm`, `s3`, `oidc` |
| Caches | Lookup counter with hit or miss, entry gauge | `runtimes`, `images`, `store` |
| Subprocesses | Spawn counter by exit class, duration histogram | `commands`, `git`, `shell` |
| Filesystem traversal | Entries-visited histogram per walk | `walker`, `glob` |
| Builds | Duration histogram, issue counter by severity | `bundler`, `engine` |
| Webhooks and tokens | Verification outcome counter | `webhooks`, `jwt` |

The candidate packages are where to look, not a confirmed list: survey a
family's call sites before instrumenting it. Format parsers carry no
metric family.[^owner-ruling] A metric belongs at a boundary someone can
act on, never on every internal call.

## Logs

- Library code logs at debug or trace, with structured values rather than
  interpolated strings. A warning is for misuse the caller can fix.
- Errors go through the typed error channel, not a log.
- Log annotation keys match the span attribute keys.
- The tool packages and the carriers count as applications for this rule:
  `cli`, `engine`, `mcp`, `cli-kit`, `mcp-kit` and `github-actions`'
  `ActionLogger` may log at any level.

## Data safety

- Never record document text, file contents, environment values, config
  values, tokens or headers.
- Record a path as the caller gave it. Never resolve a path to absolute
  for telemetry: a library does not know the project root, so it cannot
  relativize.
- Strip query strings and fragments from URLs. Prefer `url.template`.
- Error attributes carry the tag and a fixed message.

## Stability

Span names, attribute keys and metric names are public surface. Before
1.0, renaming or removing one is a minor bump with an upgrade-ledger entry
(see the [ledger entry model](../models/renovate-ledger-entry.md)). Adding
one is a minor. A refactor with identical telemetry output is a patch.

[^effect-effect]: `.repos/effect/packages/effect/src/Effect.ts` — `fn`
    (named and bare forms, span options), `fnUntraced`, `withSpan`,
    `annotateCurrentSpan`, `annotateLogs`, `logDebug` and `logTrace`.
[^effect-tracer]: `.repos/effect/packages/effect/src/Tracer.ts` —
    `SpanOptionsNoTrace.level`, `CurrentTraceLevel` (default `Info`) and
    `MinimumTraceLevel` (default `All`, forces sampling false below it).
[^effect-metric]: `.repos/effect/packages/effect/src/Metric.ts` — the
    counter, gauge and histogram constructors.
[^owner-ruling]: conversation with the repository owner, 2026-12-04 —
    the approved kit telemetry design and its follow-up ruling dropping
    the parser metrics family.
