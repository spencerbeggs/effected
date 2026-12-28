---
type: Measurement
title: Subpath Effect imports cut an esbuild consumer of semver from about 912 KB to 250 KB, and leave rolldown unchanged
description: "Measured 2026-12-28 on the built @effected/semver with Effect bundled in: four one-member consumers went from 912 to 918 KB down to 250 to 257 KB under esbuild (393 to 395 KB down to 105 to 107 KB minified) when every kit package imports Effect modules by subpath; rolldown's sizes moved by at most 8 bytes."
status: stable
stale_after: 2027-06-28T00:00:00Z
tags:
  - bundle
  - performance
sources:
  - id: local-probe
    resource: local esbuild and rolldown bundles of the built semver package before and after the import rewrite, one machine
    last_modified: 2026-12-28T00:00:00Z
  - id: codemod
    resource: ../../lib/scripts/effect-subpath-imports.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T17:56:12Z
x-okfit-integrity:
  generated:
    body: 7fcc131089c7ae72
---

# Subpath Effect imports cut an esbuild consumer of semver from about 912 KB to 250 KB, and leave rolldown unchanged

## Inputs

The built `@effected/semver` (`dist/prod/npm/pkg`) and its one kit dependency, `@effected/telemetry`, on both sides of the rewrite that moved every package's `src` and `lib` from `import { Schema } from "effect"` to `import * as Schema from "effect/Schema"`.[^codemod] Effect 4.2.2, esbuild 0.28.2, rolldown 1.6.0, measured 2026-12-28.[^local-probe]

## Method

Four consumers, each importing one member and keeping it, were bundled as ESM for Node with Effect included, minified and not, under each bundler's defaults. Before is semver's root-import build with telemetry's root-import source. After is both packages' rewritten builds; the rewritten telemetry source gives the same minified sizes. A third form, semver rewritten and telemetry still on the root, separates the two packages.

## Results

Bytes, before and after.

| Consumer | esbuild | esbuild minified | rolldown | rolldown minified |
| --- | --- | --- | --- | --- |
| `SemVerBump` | 912,208 to 250,476 | 393,427 to 104,776 | 377,132 to 377,124 | 99,842 to 99,834 |
| `InvalidComparatorError` | 918,234 to 256,596 | 395,466 to 106,845 | 232,207 to 232,207 | 64,107 to 64,115 |
| `SemVer` | 912,201 to 250,468 | 393,427 to 104,776 | 377,124 to 377,116 | 99,842 to 99,834 |
| `VersionDiff` | 913,997 to 252,911 | 394,059 to 105,674 | 381,590 to 381,582 | 100,815 to 100,807 |

The before column repeats the baseline taken earlier the same day, before the rewrite: esbuild 912,396 to 918,422 (393,427 to 395,466 minified) and rolldown 232,207 to 381,778 (64,107 to 100,815 minified).

That baseline came with an estimate of about 370 KB, 150 KB minified, for the subpath form. The estimate had semver alone rewritten. The third form reproduces it: `SemVerBump` is 369,552 bytes, 150,126 minified, while telemetry still imports from the root.

Build and typecheck time were read on the same day on a loaded machine. A forced typecheck took 15.2 s before the rewrite and 21.8, 15.3 and 15.8 s after. Forced full builds after it took 81, 76 and 98 s, with load averages of about 15 to 33 and no build from before it in the same session. The build figures support no claim in either direction.

## What it rules in or out

It justifies [the subpath rule](../conventions/effect-modules-by-subpath.md) for esbuild consumers, and shows that the rule has to cover the whole kit: one dependency left on the root adds about 119 KB, 45 KB minified. It gives rolldown consumers no reason to care. It measures one small package, so it says nothing about how much a consumer that already uses much of Effect saves.

[^local-probe]: A local script that bundled each consumer with both bundlers and counted the bytes of the output, 2026-12-28.
[^codemod]: `lib/scripts/effect-subpath-imports.ts`: the rewrite applied between the two sides.
