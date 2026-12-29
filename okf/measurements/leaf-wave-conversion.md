---
type: Measurement
title: Converting five leaf packages cut a one-member bundle under rolldown, raised it at the root under esbuild, and needed one fix round
description: "Measured 2026-12-29 on http, semver, crypto, glob and jsonc: against the flat packages, reading a value fell by 2,527 bytes in semver, 724 in glob and 7,187 in jsonc under rolldown, while a root import grew by 252 to 787 under esbuild and a subpath import shrank by 713 to 2,684; one shared codemod rewrote 149 of 154 files, the span count stayed at 673, and reviews found one Important defect in the conversions and one in the codemod."
status: draft
stale_after: 2027-06-29T00:00:00Z
tags:
  - architecture
  - bundle
sources:
  - id: wave-records
    resource: the conversion and review records of the codemod and the five packages, kept beside the plan and not committed, 2026-12-29
    last_modified: 2026-12-29T00:00:00Z
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
  - id: codemod
    resource: ../../lib/scripts/convert-imports.ts
generated:
  by: okfit/claude-code
  at: 2026-12-29T17:09:53Z
x-okfit-integrity:
  generated:
    body: 2ed1d156bf1cad76
---

# Converting five leaf packages cut a one-member bundle under rolldown, raised it at the root under esbuild, and needed one fix round

## Inputs

Five packages, converted one after another to [the module shape](../conventions/module-shape.md) by the steps of [the runbook](../runbooks/convert-a-package.md) as [the foundation wave](foundation-wave-conversion.md) had left it.[^wave-records] A shared import codemod was written first, and three defects of `jsonc` were fixed before that package converted. Each piece of work was done by one agent and reviewed by others: one reviewer for the codemod, `http` and the defect fixes, two for each of the other conversions, one reading the package and one everything else.

| Package | Modules | Conversion commits, by subject |
| --- | --- | --- |
| `http` | 3: `HttpMetrics`, `HttpTracing`, `ResponseBody` | `refactor(http): make the tracing module plain functions`, `refactor(http)!: publish the response and telemetry modules as namespaces` |
| `semver` | 6: `Comparator`, `Range`, `SemVer`, `VersionCache`, `VersionDiff`, `VersionSpecifier` | `refactor(semver): write the class members without computed keys`, `refactor(semver): make the comparator, diff and specifier modules plain functions`, `refactor(semver)!: publish the version modules as namespaces` |
| `crypto` | 9: `ConstantTime`, `DriftDecision`, `Fingerprint`, `Hmac`, `HttpRedaction`, `MessageDigest`, `Sha256Hex`, `SigV4`, `StableJson` | `refactor(crypto)!: make the comparison and redaction modules plain functions`, `refactor(crypto)!: publish the crypto modules as namespaces` |
| `glob` | 3: `GlobPattern`, `GlobSet`, `Wildcard` | `refactor(glob)!: publish the pattern modules as namespaces` |
| `jsonc` | 6: `Jsonc`, `JsoncEdit`, `JsoncFingerprint`, `JsoncFormat`, `JsoncNode`, `JsoncVisitor` | `refactor(jsonc)!: make the fingerprint and visitor modules plain functions`, `refactor(jsonc)!: publish the JSONC modules as namespaces` |

No package has a special entry or a subpath-only module.

## Method

- **Sizes** are minified bytes of a consumer of one member, bundled from the built package with `effect` external, as `pnpm bundle:budgets` measures them.[^bundle-budgets] "Before" is the size at the package's base commit, except for `jsonc`: its old source could not be built once the build tool imported the converted package, so its "before" was measured on another checkout's build of 2026-12-28, which predates the three defect fixes.
- **Codemod counts** are what `pnpm convert:imports` printed.[^codemod] *Listed* is the files that import the package the old way, *untouched* the files that only name it in a string or a comment, or already import it the new way. The run covered `packages`, `lib`, `__test__` and `scratchpad` for `http` and `semver`; the records do not state the paths for the others.
- **Spans** are the count `pnpm spans:check` prints.
- **Unchanged literals** come from parsing each changed source file outside the tests before and after, and comparing the strings, templates and regular expressions.
- **Findings** are those of the first review of each piece of work. A fix round is one set of corrections.
- **Red runs** are test runs against the source before the fix.

The figures were read from the records of the work. None was measured again for this page.

## Results

### The codemod

It was written test first, and its suite grew from 48 cases to 85 in its one fix round. Replayed on the importers of `telemetry` as they stood before the foundation wave, it rewrote the same 242 files, refused none, and gave the same import lines in all of them.

| Package | Listed | Rewritten | Untouched | Refused |
| --- | --- | --- | --- | --- |
| `http` | 22 | 22 | 10 | 0 |
| `semver` | 44 | 43 | 25 | 1 |
| `crypto` | 34 | 33 | 17 | 1 |
| `glob` | 39 | 37 | 22 | 2 |
| `jsonc` | 15 | 14 | 27 | 1 |

The refused files: an `import()` in a scratchpad template (`semver`) and one in a benchmark worker (`glob`), which both read the same in either shape and were left alone; a `vi.spyOn` of the namespace in a `webhooks` test (`crypto`); a directive comment above an import in `workspaces` (`glob`); and a re-export in the index of `package-json` (`jsonc`). The last three were changed by hand.

### Files changed by hand outside the converted package

| Package | Files, and why |
| --- | --- |
| `http` | 5 tests that hold the specifier as a string; the span scanner and its test, because two kit modules now export a type named `Instruments`; one TSDoc reference in `github` |
| `semver` | 7 calls of the renamed `SemVer.of`, in `npm`, `runtimes` and `workspaces`; 3 files of `changesets` with comments or links; 2 tests that hold the specifier as a string; one root test that used `semver` as its example of a package without a build |
| `crypto` | the refused test; 5 tests that hold the specifier as a string; TSDoc in `github-actions`, `images`, `runtimes` and `sbom` |
| `glob` | the refused module; one test that holds the specifier as a string; prose and TSDoc |
| `jsonc` | the refused index; the renamed `Jsonc.schema` in `tsconfig-json`; the reach tests of `config-file` and `markdown`; TSDoc in `source`, `markdown`, `config-file` and `package-json` |

Every conversion also changed skill pages, construct annotations, budgets, test registrations, concepts of this bundle and the context files of the package and its dependents. No total of files changed by hand was recorded.

### Sizes

| Consumer | rolldown before | rolldown after | esbuild before | esbuild after |
| --- | --- | --- | --- | --- |
| `http`, `ResponseBody.readLimited` from the root | not measured | 2,598 | not measured | 2,921 |
| `http`, `readLimited` from `./ResponseBody` | none | 2,598 | none | 2,503 |
| `semver`, `SemVer.parse` from the root | 9,298 | 6,771 | 8,890 | 9,229 |
| `semver`, `parse` from `./SemVer` | none | 6,771 | none | 6,644 |
| `crypto`, `HttpRedaction.url` from the root | not measured | 495 | not measured | 5,054 |
| `crypto`, `url` from `./HttpRedaction` | none | 495 | none | 608 |
| `glob`, `GlobPattern.compile` from the root | 49,763 | 49,039 | 48,987 | 49,239 |
| `glob`, `compile` from `./GlobPattern` | none | 49,039 | none | 48,274 |
| `jsonc`, `Jsonc.parse` from the root | 18,292 | 11,105 | 18,207 | 18,994 |
| `jsonc`, `parse` from `./Jsonc` | none | 11,105 | none | 15,523 |

"None" means the subpath did not exist. Before the conversion the root member of `semver` was the class `SemVer`, which carried `parse` as a static.

### Budgets

A budget is the limit in bytes, kept 500 to 1,000 above the size.[^budgets]

| Entry | rolldown | esbuild | Why |
| --- | --- | --- | --- |
| `semver` root | 10,000 to 7,500 | 9,500 to 10,000 | rolldown drops the unused functions; esbuild keeps the whole namespace |
| `glob` root | 50,500 to 50,000 | 49,500 to 50,000 | the same; the size grew by 252 bytes under esbuild and left too little headroom |
| `jsonc` root | 19,000 to 12,000 | 19,000 to 19,500 | the same |
| `http` root and `./ResponseBody` | 3,500 | 3,500 | new |
| `semver` `./SemVer` | 7,500 | 7,500 | new |
| `crypto` root | 1,000 | 6,000 | new |
| `crypto` `./HttpRedaction` | 1,000 | 1,500 | new |
| `glob` `./GlobPattern` | 50,000 | 49,000 | new |
| `jsonc` `./Jsonc` | 12,000 | 16,500 | new |

Each `absent` marker was seen to fail on a member that uses its code, but for two at the root: `status_class` in `http` and `effected.semver.Range.parse` in `semver`.

### Spans and literals

The span count was 673 before and after every conversion, and no span changed its name. The literals of the changed source differ only where intended: import specifiers in all five, the `Equal`, `Hash` and inspect keys in `semver`, and the JSON pointer escape in `crypto` and `jsonc`, four literals in each, which core's `JsonPointer.escapeToken` replaced.

### The three `jsonc` defects

[The evaluation against core](../decisions/jsonc-against-core-jsonc.md#defects-found-in-the-kit-package) describes them. Each was fixed test first in a commit of its own.

| Defect | Red run |
| --- | --- |
| U+2028 and U+2029 refused inside a string | 7 failures in `jsonc`; two of them also held a wrong expected offset, corrected before the fix |
| An edit beside either character goes wrong | 20 failures in `jsonc` and 16 in `package-json`, taken before the first fix; the first fix cured all but 2 |
| Other white space accepted between tokens | 18 failures of 378 in `jsonc` |

The remaining two failures of the second defect showed a second fault, in how the editor infers the indentation of a document. The third fix refuses text that was accepted, so every tracked `*.json`, `*.jsonc` and `bun.lock` was parsed before and after it: 1,498 of 1,521 files parsed both times, with identical output. So did all 1,108 `tsconfig*.json` and `package.json` files under the package store. The 23 that failed are test inputs of `yaml` that hold several documents or none.

### Review findings

| Work | Critical | Important | Minor | Fix rounds |
| --- | --- | --- | --- | --- |
| The codemod | not recorded | 1 | 8 | 1 |
| `http` | 0 | 0 | 6 | 0 |
| `semver` | 0 | 0 | 11 | 0 |
| `crypto` | 0 | 0 | 8 | 0 |
| `glob` | 0 | 0 | 7 | 0 |
| The `jsonc` defects | 0 | 0 | 4 | 0 |
| `jsonc` | 0 in the package, not recorded for the rest | 1 | 11 | 1 |

Minor findings of two reviewers are added together. The two Important ones:

- The codemod rewrote a class read through a cast that it should have refused. Its fix round took five of the Minor findings too.
- `jsonc`: the generated construct table of a dependent, `tsconfig-json`, still named a removed function. `pnpm constructs:check` does not compare the tables and was green; `pnpm ci:construct-index` does and was red.

The Minor findings not fixed at once were mostly prose that used a namespace's name as a type, and forms of import that an upgrade-ledger pattern does not find. A second review, of the `jsonc` fix round alone, found both of the findings it took addressed and nothing newly broken, and approved it.

## What it rules in or out

- **Rolldown gains at the root, with no change of import path.** The one-member bundle fell by 27% in `semver` and 39% in `jsonc`. In `glob` it fell by 1%, because the member needs the engine and the engine is most of the package.
- **A root namespace costs an esbuild consumer, and more than the flat name did.** Against the old flat import it added 339 bytes in `semver`, 252 in `glob` and 787 in `jsonc`. Against the subpath of the same module it costs 418 bytes in `http`, 965 in `glob`, 2,585 in `semver`, 3,471 in `jsonc` and 4,446 in `crypto`, where it is eight times the size.
- **A subpath import beats the old flat import under both bundlers** in the three packages measured on both sides. Under esbuild it saved 2,246 bytes in `semver`, 713 in `glob` and 2,684 in `jsonc`.
- **A subpath does not always give both bundlers the same bundle.** They differ by at most 127 bytes in `http`, `semver` and `crypto`, as in the foundation wave, but by 765 in `glob` and 4,418 in `jsonc`, where esbuild ships more. The records do not explain the difference.
- **No static that reads `this` was found.** The records list the statics the kit declared on the `Schema` classes of `semver`, `crypto`, `glob` and `jsonc`, and none reads it, so none had to stay on its class. They hold no such list for `http`, and say nothing of packages not yet converted.
- **The defects that reach a review are still in names, prose and generated files.** No reviewer found one in the logic of a converted function. A probe of 490 cases against `jsonc` before its conversion found no difference.

Not measured: sizes before conversion for `http` and `crypto`; `jsonc` before its conversion with the defects fixed; build time; the size of the published package; any consumer outside this repository; bundlers other than rolldown and esbuild; and the time a conversion took.

[^wave-records]: The implementers' and reviewers' records of the codemod, the three fixes and the five conversions, 2026-12-29.
[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header, `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the entries of the five packages.
[^codemod]: `lib/scripts/convert-imports.ts`: its header and what the command prints.
