---
type: Measurement
title: The oauth conversion branch took 99 bytes off the discover bundle under rolldown and added 151 from the root under esbuild
description: "Measured 2027-01-02 from base a8065796f on oauth: a root import of OAuthMetadata.discover went from 8,539 to 8,440 minified bytes under rolldown and from 8,640 to 8,791 under esbuild, a subpath import is 8,440 and 8,630, the build takes 3.3 to 3.5 seconds as before, the kit's converted packages went from 32 to 33 of 57 and no span moved."
status: stable
stale_after: "2027-07-02T00:00:00Z"
tags:
  - architecture
  - bundle
sources:
  - id: wave-records
    resource: the controller's ledger and the implementers' reports of the conversion, kept beside the plan and not committed, 2027-01-02
    last_modified: "2027-01-02T00:00:00Z"
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
  - id: built-package-test
    resource: ../../packages/oauth/__test__/integration/built-package.int.test.ts
  - id: module-index
    resource: ../../__test__/module-index.test.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T20:18:44Z
x-okfit-integrity:
  generated:
    body: f7a48fa61e75d338
  verified:
    by: human:spencer
    at: 2027-01-02T20:43:38Z
    content: 3340a4640e2c1d6e
    resources:
      '../../lib/scripts/bundle-budgets.ts': 18996190dfd9381a
      '../../lib/configs/bundle-budgets.json': 9576648a370b2c60
      '../../packages/oauth/__test__/integration/built-package.int.test.ts': 1db89b58c89c3f2a
      '../../__test__/module-index.test.ts': 86f485f1ae06eebd
verified:
  - by: human:spencer
    at: 2027-01-02T20:43:38Z
---

# The oauth conversion branch took 99 bytes off the discover bundle under rolldown and added 151 from the root under esbuild

## Inputs

`@effected/oauth` was converted to [the module shape](../conventions/module-shape.md) by [the runbook](../runbooks/convert-a-package.md), from commit `a8065796f`.[^wave-records] It became the 33rd converted package. The conversion made nine modules: four on the root, four behind `./node` and one behind `./testing`. The same branch fixed defects and added API, so the sizes below are of the whole branch and not of the change of shape alone. "After" is commit `da56cefd5`.

## Method

- **Sizes** are minified bytes, not compressed, of a consumer of one member bundled from the built package with `effect` external, as `measure` of `lib/scripts/bundle-budgets.ts` does.[^bundle-budgets] Each cell is rolldown, then esbuild.
- **Before** is the base commit, extracted with `git archive`, installed from its own lockfile and built, and measured by the same `measure` with that directory as its root. The directory was in the session's scratch space and no longer exists, so a repeat has to build it again. The package had no budget then. **After** is this branch's build, measured in the same run.
- **Build time** is three forced runs of `pnpm build --filter @effected/oauth --force` at each commit on 2027-01-02, one after the other, on a Mac whose load average was about 7. The figures are what the builder and turbo printed.
- **Published size** is what the build journal records for the package.
- **Converted packages** are counted by the `module-index` gate, and by the manifests that declare `"./*"`.[^module-index]

## Results

### Sizes

| Member | Before | After | Limit |
| --- | --- | --- | --- |
| `OAuthMetadata.discover`, root | 8,539 / 8,640 | 8,440 / 8,791 | 9,000 / 9,500 |
| `discover`, `./OAuthMetadata` | none | 8,440 / 8,630 | 9,000 / 9,500 |

"None" means the subpath did not exist. The limits are new and are those of `lib/configs/bundle-budgets.json`.[^budgets] Before and after, neither bundle holds the span names of `OAuthClient.make`, `OAuthClient.refresh` or `Session.signIn`.

### Package, build and tests

| What | Before | After |
| --- | --- | --- |
| Converted packages in the kit, of 57 | 32 | 33 |
| Source files, and lines with comments | 28, and 4,125 | 29, and 4,395 |
| `oauth` spans | 17 | 17 |
| Build, in the builder | 3.3, 3.4 and 3.5 s | 3.3, 3.3 and 3.5 s |
| Build, for turbo's 10 tasks | 6.8, 6.9 and 7.1 s | 6.7, 7.0 and 7.2 s |
| Published size, and gzipped | 232,189 and 87,945 bytes | 241,472 and 90,759 bytes |
| Suppressed build reports | 25 | 31 |

The kit had no importer of the package. The branch wrote upgrade-ledger entries `0300` to `0316`.

### TS2883 in a consumer

With TypeScript 7.1.2 and `declaration: true`, every un-annotated export of the fixture that is built on `Session.make` fails where its file does not import the module of `./node` that a type it needs is in. That is so for a file that imports some of those modules by name, and for one that imports none and derives its exports from another file's. The types that could not be named include classes and the interface `Session`. On the published 0.3.1, which exported flat names, such exports compiled. The same exports compile with the entry imported as one namespace, and with an annotation. No error names a type of the root.[^built-package-test]

## What it rules in or out

- **The branch barely moved a small member that was already apart**: about 1% less under rolldown. `discover` was in a module of its own and never reached the client, so the shape had little to drop. What part of the change is the shape's and what part the branch's fixes' was not measured.
- **The root import costs an esbuild consumer 161 bytes more than the subpath.** esbuild keeps every member of a namespace it reaches through the index. The root import is also larger than it was before the branch, and the subpath is 10 bytes smaller than the old root.
- **The branch does not slow the build** by an amount that three runs show.
- **A `./node` entry costs its consumers TS2883**, and a namespace import of the entry ends it. Other packages with such an entry were not checked.

Not measured: any size compressed but the package's own, a consumer outside this repository, and bundlers other than rolldown and esbuild.

[^wave-records]: The ledger and reports of the conversion, 2027-01-02.
[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header and `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the two `@effected/oauth` entries.
[^built-package-test]: `packages/oauth/__test__/integration/built-package.int.test.ts` and its fixture `consumer`.
[^module-index]: `__test__/module-index.test.ts`: the count it prints.
