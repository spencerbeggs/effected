---
type: Measurement
title: Converting nine small packages took the kit from 13 converted packages to 22 and cut most one-member bundles under rolldown
description: "Measured 2026-12-30 from base 4ac26be66 on github-commands, spdx, webhooks, s3, templates, jsonl, store, images and jwt with oidc merged in: converted packages went from 13 to 22 and workspace packages from 60 to 59, the span count stayed at 673, 19 budgets were added, a jwt verify fell from 11,890 to 5,433 bytes under rolldown, and a root import under esbuild keeps the whole namespace it names."
status: stable
stale_after: 2027-06-30T00:00:00Z
tags:
  - architecture
  - bundle
sources:
  - id: wave-records
    resource: the implementation and review records of the nine conversions and the oidc merge, kept beside the plan and not committed, 2026-12-30
    last_modified: 2026-12-30T00:00:00Z
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
  - id: budget-test
    resource: ../../__test__/bundle-budgets.test.ts
  - id: codemod
    resource: ../../lib/scripts/convert-imports.ts
  - id: ledger
    resource: ../../plugin/skills/upgrade/references/ledger
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T01:36:40Z
x-okfit-integrity:
  generated:
    body: 7f3a01ae5ce514d7
  verified:
    by: human:spencer
    at: 2026-12-31T02:33:26Z
    content: 1f04af9195f349fd
verified:
  - by: human:spencer
    at: 2026-12-31T02:33:26Z
---

# Converting nine small packages took the kit from 13 converted packages to 22 and cut most one-member bundles under rolldown

## Inputs

Nine small packages were converted to [the module shape](../conventions/module-shape.md) by [the runbook](../runbooks/convert-a-package.md), starting at commit `4ac26be66`.[^wave-records] `oidc` was merged into `jwt` first, by the steps now in [merge a package](../runbooks/merge-a-package.md).

The kit held 60 workspace packages at the base and holds 59 after. The converted packages, those whose manifest declares `"./*"`, went from 13 to 22, read from the manifests at both commits.

## Method

- **Source lines** are all lines of the files under `packages/<pkg>/src`, comments included: at the base by `git ls-tree -r` and `git show`, after by `git ls-files` and `wc -l`.
- **Importer files** are the files outside the package that hold an import statement of it at the base: `git grep -lE '(from|import\()[[:space:]]*\(?"@effected/<pkg>("|/)' 4ac26be66 -- packages __test__ lib ':!*.md' ':!packages/<pkg>'`.
- **Codemod counts** are what `pnpm convert:imports` printed: files listed, rewritten, untouched and refused. Listed is rewritten plus refused.[^codemod]
- **Spans** are the rows of the package's generated span page, at the base and after. `pnpm spans:check` prints the kit's total.
- **Sizes** are minified bytes, not compressed, of a consumer of one member bundled from the built package with `effect` external, as `measure` of `lib/scripts/bundle-budgets.ts` does.[^bundle-budgets] "Before" is a root import at the base, taken by that function during each conversion. "After" is from the conversion records, and every budgeted member was printed again with the same value by `pnpm bundle:budgets` on 2026-12-30.
- **Budget counts** are the entries of `lib/configs/bundle-budgets.json` at the two commits.[^budgets]

## Results

### Packages

| Package | Source lines, before | After | Importer files | Codemod: listed, rewritten, untouched, refused | Spans, before and after |
| --- | --- | --- | --- | --- | --- |
| `github-commands` | 398 | 427 | 33 | 33, 29, 8, 4 | 0, 0 |
| `spdx` | 2,804 | 2,820 | 5 | 4, 4, 11, 0 | 3, 3 |
| `webhooks` | 1,120 | 1,084 | 0 | 0, 0, 1, 0 | 8, 8 |
| `s3` | 1,853 | 1,854 | 0 | run after the change: 1, 0, 3, 0 | 5, 5 |
| `templates` | 1,697 | 1,757 | 1 | 1, 1, 6, 0 | 9, 9 |
| `jsonl` | 3,259 | 3,352 | 9 | 9, 9, 12, 0 | 3, 3 |
| `store` | 3,089 | 3,226 | 10 | 12, 12, 16, 0 | 13, 13 |
| `images` | 1,062 | 1,075 | 2 | 2, 2, 3, 0 | 7, 7 |
| `jwt` | 2,124, and 362 in `oidc` | 2,458 | 12 of `jwt`, 13 of either | 28, 28, 9, 0 | 9 and 2 in `oidc`, 11 |

The kit's span count was 673 before and after. Only the merge renamed spans: two of `oidc`'s. The nine conversions and the merge wrote upgrade-ledger entries `0217` to `0231`: 15 breaking entries, 11 that the compiler shows and 4 that only a run does.[^ledger]

### Sizes

Each cell is rolldown, then esbuild. "None" means the subpath did not exist.

| Member | Before, root | After, root | After, subpath |
| --- | --- | --- | --- |
| `github-commands` `WorkflowCommand.addMask` | 942 / 938 | 359 / 1,002 | 359 / 357 |
| `spdx` `SpdxExpression.parse` | 53,949 / 56,235 | 53,164 / 55,928 | 53,164 / 54,693 |
| `spdx` `License.parse` | 48,004 / 49,319 | 47,765 / 49,513 | 47,765 / 49,085 |
| `webhooks` `SharedSecret.verify` | 6,102 / 6,320 | 3,038 / 6,407 | 3,038 / 3,176 |
| `webhooks` `GitHub.verify` | 4,202 / 4,455 | 4,117 / 4,520 | 4,117 / 4,388 |
| `webhooks` `Stripe.verify` | 4,768 / 4,993 | 4,683 / 5,058 | 4,683 / 4,926 |
| `s3` client layer | 28,831 / 29,364 | 28,841 / 29,835 | 28,841 / 29,405 |
| `s3` not-found error | 626 / 373 | 831 / 29,845 | 831 / 702 |
| `templates` `SectionDocument.parse` | 11,391 / 11,050 | 11,090 / 11,101 | 11,090 / 10,796 |
| `jsonl` `Line.parseResult` | 1,304 / 1,168 | 676 / 1,280 | 676 / 537 |
| `images` `ImageFacts.decode` | 6,764 / 6,819 | 6,711 / 6,961 | 6,711 / 6,771 |
| `images` `ImageCache.layer` | 12,446 / 12,484 | 8,941 / 9,303 | not measured |
| `images` `ImageCacheKey.fromParams` | 4,635 / 4,703 | 4,612 / 4,830 | not measured |
| `jwt` `Jwt.verify` | 11,890 / 12,202 | 5,433 / 6,918 | 5,433 / 5,603 |
| `jwt` `Jws`, unverified decode | 10,773 / 10,936 | 2,557 / 10,987 | 2,557 / 2,682 |
| `jwt` `JwksResolver.layer` | 20,361 / 20,913 | 19,686 / 20,658 | 19,685 / 20,339 |
| `jwt` `JwtKey.fromJwk` | 5,839 / 5,803 | 4,074 / 5,789 | 4,074 / 4,147 |
| `jwt` `JwksStore` | 752 / 662 | 260 / 793 | 260 / 302 |
| `jwt` `Oidc.verify`, from `oidc` | 25,133 / 25,927 | 6,424 / 7,788 | 6,430 / 6,982 |
| `jwt` `IdTokenClaims`, from `oidc` | 12,742 / 12,757 | 1,005 / 889 | 1,005 / 749 |
| `jwt` `IdentityToken`, from `oidc` | 506 / 483 | 243 / 826 | 243 / 246 |

`images` `ImageCache.layer` and `ImageCacheKey.fromParams` were imported from the `./cache` entry before and from the root after.

`store` has no "before" row in that table: `measure` cannot bundle the base package, whose consumer needs the SQLite driver. A separate script that links the driver measured `Store.layer` from the root at 22,972 bytes under rolldown and 23,215 under esbuild before the layers moved behind `./node`, and 15,645 and 15,480 after. These compare with each other and not with the table above, and `node:sqlite` was in the bundle before and not after. By `measure`, after: `Store.layer` 15,263 / 15,649 from the root and 15,263 / 15,122 by subpath, `SqlCache.layer` 13,229 / 14,779 from the root, `Utf8Bytes.FromString` 631 / 713 from the root and 631 / 579 by subpath.

### Budgets

The budgets went from 27 entries to 46. All 19 new ones belong to these packages: one for `github-commands`, two each for `spdx`, `webhooks`, `s3`, `templates`, `jsonl` and `images`, and three each for `store` and `jwt`.[^budgets]

Two of the 19 needed a change to the control in `__test__/bundle-budgets.test.ts`:[^budget-test]

- `github-commands` `WorkflowCommand.addMask` from the root, 359 / 1,002 bytes against limits of 1,000 / 2,000. The package declares a dependency and its consumer bundle holds no import, which the entry states with `importFree`.
- `store` `Store.layer` from the root, 15,263 / 15,649 bytes against limits of 16,000 / 16,500. The control no longer reads the string literal `"import"` in `store`'s migration engine as an import statement.

## What it rules in or out

- **esbuild keeps a whole namespace through the root and drops the namespaces a consumer does not name.** `webhooks`' `SharedSecret.verify` is 6,407 bytes from the root and 3,176 by subpath. `images`' `ImageFacts.decode` is 6,961 from the root and 6,771 by subpath, without the four namespaces the consumer does not name. The `s3` not-found error is the extreme: 29,845 bytes from the root, the whole client, and 702 by subpath. A consumer on esbuild imports the module subpath.
- **Rolldown gains at the root with no change of import path**, most where a class held a live layer. `Oidc.verify` fell from 25,133 to 6,424 bytes because the resolver's layer was a static of the class it named.
- **Moving a driver behind `./node` saves more than the namespace shape does.** `store`'s `Store.layer` root went from 22,972 to 15,645 bytes under rolldown.
- **A large member barely moves.** `spdx`'s parsers, the `s3` client and the `jwt` resolver layer are within a few percent of their old sizes.
- **The `Store.layer` budget also holds that it reaches no driver.** The budget's consumer is given `effect` and the kit packages alone, so a bundle that imported a driver would fail as unresolved.

Not measured: build time, the size of the published packages, any consumer outside this repository, bundlers other than rolldown and esbuild, and the time the work took.

[^wave-records]: The implementers' and reviewers' records of the nine conversions and the merge, 2026-12-30.
[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header, `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the entries at `4ac26be66` and after.
[^budget-test]: `__test__/bundle-budgets.test.ts`: `assertImports` and `specifiersOf`.
[^codemod]: `lib/scripts/convert-imports.ts`: its header and what the command prints.
[^ledger]: `plugin/skills/upgrade/references/ledger`: the files `0217` to `0231`.
