---
type: Incident
title: Release 0.29.8 split @effected/npm into two copies inside @effected/workspaces
description: "A manifest-only patch of @effected/npm re-released @effected/pnpm, which floored its peer on the patch, while @effected/bun and @effected/package-json were not re-released and kept the old floor as regular dependencies; a consumer graph already holding the old version deduped them onto it, loaded two copies of npm inside workspaces' own closure, and drew a duplicatePackage warning on every file."
status: stable
x-okfit-occurred: "2026-12-09"
x-okfit-guard: ../../__test__/release-ripple.test.ts
tags:
  - release
  - deps
sources:
  - id: issue-1653
    resource: https://github.com/spencerbeggs/effected/issues/1653
    title: "Release 0.29.8 splits @effected/npm inside @effected/workspaces; upgrade skill and stale-edges miss it"
  - id: release-pr
    resource: https://github.com/spencerbeggs/effected/pull/1651
    title: "release: 23 packages"
  - id: ripple-test
    resource: ../../__test__/release-ripple.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-09T19:44:24Z
x-okfit-integrity:
  generated:
    body: 2553c2fc1d9872ea
  verified:
    by: human:spencer
    at: 2026-12-10T01:45:45Z
    content: dff7915ec7d45de1
verified:
  - by: human:spencer
    at: 2026-12-10T01:45:45Z
---

# Release 0.29.8 split @effected/npm into two copies inside @effected/workspaces

## What shipped broken

The release behind `@effected/pnpm-plugin-effected` 0.29.8[^release-pr]
shipped `@effected/npm` 0.38.1, a manifest-only patch that moved its
`@effected/glob` range to `^0.26.0`. `@effected/pnpm` 0.5.1 re-released
beside it (it depends on `glob`, which took a minor) and peered
`@effected/npm` `^0.38.1`. `@effected/bun` 0.3.1 and
`@effected/package-json` 0.35.3 were not re-released: a patch leaves a
`^0.38.0` range satisfied, so Changesets had no reason to release them, and
they kept `@effected/npm` `^0.38.0` as a regular dependency.[^issue-1653]

## What it looked like

A downstream workspace that also installed dev tools on the previous kit
release (which pin `@effected/npm` 0.38.0 exactly) got, after a fresh
lockfile, `@effected/workspaces` 0.52.1 with `npm`, `lockfiles` and `pnpm`
on 0.38.1 and `bun` and `package-json` deduped down to 0.38.0. The
workspace's own closure, not a tool's, loaded two copies. `effect-tsgo`
reported `effect(duplicatePackage)` on every file, about 670 warnings across
seven packages, while the build and the tests stayed green because the two
versions hold identical code. The consumer's workaround was two
parent-scoped overrides (`"@effected/bun>@effected/npm"`,
`"@effected/package-json>@effected/npm"`) and a fresh lockfile.[^issue-1653]

## Root cause

`workspace:^` publishes the dependency's version at build time as the
floor, so whether a dependent's floor moves depends on whether the
dependent releases. The kit's release rules gated only peer dependents (the
breaking-floor gate, for a floor across a breaking line) and left regular
dependents alone, on the reasoning that a regular dependency nests
privately and strands no consumer. Inside one caret line it does not nest:
pnpm dedupes it onto whatever copy in range the graph already holds, and
sibling packages released together then disagree about which copy that is.

## The guard

[Every kit dependent re-releases with its dependency](../decisions/dependent-re-release.md):
`.changeset/config.json` sets `updateInternalDependents: "always"`, so
`bun` and `package-json` would have re-released with `npm` and floored on
0.38.1. `__test__/release-ripple.test.ts` asserts the option and replays
this release's shape with and without it.[^ripple-test]

The other gaps #1653 reports are outside this guard: the plugin's upgrade
skill, whose `stale-edges` script labelled these edges as stale kit parents
and whose step 3 named only the import-time failure as the tell of a harmful
split.

[^release-pr]: <https://github.com/spencerbeggs/effected/pull/1651>
[^issue-1653]: <https://github.com/spencerbeggs/effected/issues/1653>
[^ripple-test]: `__test__/release-ripple.test.ts` — the 0.29.8 shape, with
    and without `updateInternalDependents`.
