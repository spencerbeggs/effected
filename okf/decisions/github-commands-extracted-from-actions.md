---
type: Decision
title: The workflow-command grammar left github-actions for its own pure package
description: "WorkflowCommand and the neutralizer live in the pure @effected/github-commands so a boundary-tier package can neutralize without the integrated github-actions tier and @effect/platform-node."
status: stable
tags: [architecture, deps, security]
generated:
  by: okfit/claude-code
  at: 2026-12-27T02:57:47Z
x-okfit-integrity:
  generated:
    body: de75369d2db3c58a
  verified:
    by: human:spencer
    at: 2026-12-10T01:35:52Z
    content: d93726f62a9bd9bc
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2026-11-02T17:04:46Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
---

# The workflow-command grammar left github-actions for its own pure package

## Context

`WorkflowCommand` rendered the GitHub Actions command protocol inside
`@effected/github-actions`, an integrated-tier package with a required peer on
`@effect/platform-node`. Neutralizing text so the runner cannot read it as a
command is the same grammar from the other end, and `@effected/cli-kit` (boundary
tier) needs it: its renderers, `CliMessage`, the failure report and the loggers
all write consumer-supplied text into a log that the runner parses. `cli-kit` could
not take `github-actions` for that: layering forbids a boundary package taking
an integrated one, and it would drag the platform package into every CLI.

The first answer was a copy: `cli-kit` carried its own escaping and its own
neutralizer, with a comment that the duplication was deliberate. The copy made
two implementations of one protocol, and the neutralizer's first version modelled
only one of the runner's two parsers.

## Decision

The grammar moves to a pure, dependency-free package,
[`@effected/github-commands`](../modules/github-commands.md), holding
`WorkflowCommand` (moved unchanged) and `CommandNeutralizer` (the two-parser
rule). `@effected/github-actions` takes a regular `workspace:^` dependency on it
and re-exports `WorkflowCommand` and `AnnotationProperties` from its entrypoint,
so existing consumers keep compiling, and `CommandNeutralizer` beside them
(#1640); `@effected/cli-kit` takes the same regular
dependency and drops its copies.

It is a regular dependency, not a peer, because the peer-or-regular choice is the
[shared-instance contract](../conventions/peer-dependency-discipline.md), and this
package has none: no `effect`, no dependency but
[`@effected/source`](../modules/source.md), which has none itself, no service, tag or schema class,
static functions and a structural interface, and no `instanceof` anywhere, so two
copies in a tree behave identically and are harmless. The singletons that do need
one shared instance, `effect` and `@effect/platform-node`, are already peers of
the packages that use them.

The reasons:

- One implementation of one protocol, so a correction (the legacy `##[` parser
  anywhere in a line) reaches `ActionLogger`, both `cli-kit` loggers and the
  renderers at once.
- The kit's packages interlock rather than copy: where a pure rule is shared, a
  pure package at the lowest layer is the place, and any tier may depend on it.
- It costs consumers nothing: no `effect`, no platform, and nothing for them to
  install or satisfy, because it arrives as a regular dependency.

## Consequences

- There is no exported detector, so the grammar package never offers a second
  opinion of what a command is; each consumer's tests carry an independent oracle.

This supersedes nothing: it extracts, and the earlier `cli-kit` copy was never a
recorded decision beyond a code comment.
