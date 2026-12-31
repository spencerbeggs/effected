---
type: Measurement
title: Converting markdown cut a parse from 116,671 to 100,222 bytes under rolldown and made applyAll linear in the number of edits
description: 'Measured 2026-12-31 from base 79103bdbc on markdown: what the conversion and the two defect fixes beside it changed in sizes, importers, test cases, spans and the growth of applyAll. Then, from base 0c24304e2, what merging markdown-lint into it and converting the lint changed in files, sizes, spans and cases.'
status: draft
stale_after: 2027-06-30T00:00:00Z
tags:
  - architecture
  - bundle
sources:
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
  - id: codemod
    resource: ../../lib/scripts/convert-imports.ts
  - id: growth
    resource: ../../packages/markdown/__test__/apply-all.hostile.test.ts
  - id: property
    resource: ../../packages/markdown/__test__/outline.property.test.ts
  - id: ledger
    resource: ../../plugin/skills/upgrade/references/ledger
  - id: pull-1900
    resource: https://github.com/spencerbeggs/effected/pull/1900
  - id: lint-decision
    resource: ../decisions/markdown-lint-in-markdown.md
generated:
  by: okfit/claude-code
  at: 2026-12-31T22:54:32Z
x-okfit-integrity:
  generated:
    body: ac476913bac8d5ba
  verified:
    by: human:spencer
    at: 2026-12-31T23:03:42Z
    content: ca28da0267ea10a3
verified:
  - by: human:spencer
    at: 2026-12-31T23:03:42Z
---

# Converting markdown cut a parse from 116,671 to 100,222 bytes under rolldown and made applyAll linear in the number of edits

## Inputs

`markdown` was converted to [the module shape](../conventions/module-shape.md) by [the runbook](../runbooks/convert-a-package.md). For the conversion, "before" is commit `79103bdbc` and "after" is commit `bb064a410`, the converted branch with its two defect fixes: `applyAll` refusing an edit outside the text in the four format packages, and the outline insertion under a link reference definition described in [`@effected/markdown`](../modules/markdown.md). The sizes, growth and test counts therefore hold the fixes as well as the conversion.

[The merge of markdown-lint](#the-merge-of-markdown-lint) is measured apart, by [the merge runbook](../runbooks/merge-a-package.md). There "before" is commit `0c24304e2`, "merged" is `17e019073` and "after" is `70600a7ea`, which holds the merge, the conversion of the lint modules and the fixes of both reviews.

## Method

Taken on 2026-12-31 on an Apple M4 Pro with Node 26.15.0. The base was a copy of `79103bdbc` made with `git archive`, installed from the frozen lockfile and built with `pnpm build --filter`.

- **Source files and lines**: `git ls-tree -r --name-only <ref> packages/markdown/src`, and `git show` of each file through `wc -l`, comments included.
- **Importer files**: `git grep -lE '(from|import\()[[:space:]]*\(?"@effected/markdown("|/)' 79103bdbc -- packages __test__ lib ':!*.md' ':!packages/markdown'`.
- **Codemod counts**: a dry run of `pnpm convert:imports --table <table> packages lib __test__` on the base copy, with a table of 151 names rebuilt from the conversion's name table.[^codemod]
- **Spans**: the rows of the package's generated span page, and the total `pnpm spans:check` prints.
- **Test cases**: `pnpm vitest run packages/<pkg>/`, and the same with `EFFECTED_TEST_TIER=hostile`, on both copies.
- **Sizes**: minified bytes of a consumer of one member, bundled from the built package with `effect` external, by `measure` of `lib/scripts/bundle-budgets.ts`, which takes the root of the copy to measure.[^bundle-budgets]
- **Growth**: `Growth.assertOrder` over `MarkdownEdit.applyAll` as `apply-all.hostile.test.ts` sets it up, 16,000 edits against 64,000, with `report` naming a file and `bound` raised so that the base run finished; three readings on each copy.[^growth]
- **Property failure rate**: `EFFECTED_TEST_DEPTH=full pnpm vitest run packages/markdown/__test__/outline.property.test.ts`, run again and again on each copy.[^property]
- **The merge**: files by `git diff -M --name-status` and `git ls-tree`, lines through `wc -l` with comments, sizes by the same `measure` over a `git archive` copy of `0c24304e2` installed and built the same way. The hostile cases of `0c24304e2` were run on that copy: 67 in `markdown`, which had 56 at `bb064a410` and gained the 11 of `format.hostile.test.ts` in between, and 60 in `markdown-lint`. Its other case totals are the merge's own record and were not run again.

## Results

### The package

| Figure | Before | After |
| --- | --- | --- |
| Source files | 82 | 82 |
| Source lines | 17,221 | 17,287 |
| `markdown` spans | 13 | 13 |
| Spans in the kit | 673 | 673 |
| `markdown` cases, and files | 4,342 in 61 | 4,398 in 63 |
| `markdown` hostile cases, and files | 55 in 3 | 56 in 4 |
| `markdown-lint` cases | 1,172 | 1,188 |
| `markdown-lint` hostile cases | 60 | 60 |
| Budget entries in the kit | 46 | 51 |

`markdown` had no budget before and has three. The other two new entries are `source`'s for `SourceEdit.applyAll`.[^budgets] The conversion and the fixes wrote upgrade-ledger entries `0232` to `0235`.[^ledger]

### Importers and the codemod

88 files outside the package imported it: 83 in `markdown-lint`, 2 in `cli-kit`, 2 in `github-actions` and 1 in `lib`. The codemod read 3,832 files and listed 91: 89 to rewrite and 2 refused (`lib/benchmark/worker.mjs` for a dynamic `import()`, and `markdown-lint/src/PositionMapping.ts` for two names of `@effected/source` the table lacks). It named 31 more as holding the name only in a string, a comment or a converted import.

### Sizes

Each cell is rolldown, then esbuild. "Before" is a root import.

| Member, after | Before, root | After, root | After, subpath |
| --- | --- | --- | --- |
| `Markdown.parse` | 116,671 / 121,139 | 100,222 / 119,871 | 100,215 / 104,674 |
| `Markdown.parseResult` | 116,677 / 121,145 | 99,432 / 119,877 | 99,423 / 103,848 |
| `Markdown.stringifyResult` | 116,681 / 121,149 | 13,963 / 119,881 | 13,963 / 14,172 |
| `MarkdownStringify.stringifyResult` | 17,577 / 17,789 | 13,861 / 14,973 | 13,861 / 13,954 |
| `MarkdownDocument.parse` | 126,181 / 118,836 | 114,390 / 118,855 | 114,393 / 118,579 |
| `MarkdownFormat.formatToString` | 124,720 / 129,044 | 104,975 / 126,985 | 104,970 / 109,372 |
| `MarkdownEdit.applyAll` | 586 / 549 | 834 / 1,135 | 834 / 798 |
| `Mdast.toMdast` | 54,395 / 58,487 | 40,967 / 58,601 | 40,967 / 48,032 |
| `MarkdownVisitor.walk` | 4,062 / 4,076 | 1,011 / 2,009 | 1,011 / 976 |
| `MarkdownDiagnostic.MarkdownDiagnostic` | 2,388 / 2,432 | 282 / 2,611 | 282 / 242 |
| `MarkdownNode.Text` | 8,731 / 542 | 8,705 / 7,521 | 8,705 / 516 |

The `./stringify` entry of the base gave 18,418 / 18,618 for `stringify`, and `./MarkdownStringify` gives 14,702 / 14,775.

### Growth of `applyAll`

| Copy | 16,000 edits, ms | 64,000 edits, ms | Work at four times the edits |
| --- | --- | --- | --- |
| Before | 21.6, 21.5, 21.2 | 1,288, 1,434, 1,456 | 59.5x, 66.6x, 68.7x |
| After | 0.50, 0.48, 0.49 | 2.00, 1.95, 2.15 | 3.99x, 4.04x, 4.40x |

The times are CPU milliseconds of one run, in the order of the three readings.

### The outline insertion property

On the base, `holds at every place of random joins of corpus examples` failed 18 of 80 full-depth runs. One captured counterexample is a setext heading whose text line starts with a tab, directly under a link reference definition. On the converted branch it passed 40 of 40.

A test in the "Test 2" shard of CI was red once on pull request 1900.[^pull-1900] This defect is the likely cause. The CI log was never read, so neither the failing test nor the cause is confirmed. A pull-request run reads this property at the sample depth, 150 runs against 2,000, so it meets such an input less often than the rate above; that rate was not measured.

### The merge of markdown-lint

| Figure | Before | After |
| --- | --- | --- |
| Packages in `packages/` | 59 | 58 |
| Source files | 86 in `markdown`, 88 in `markdown-lint` | 173 |
| Source lines | 18,443 and 11,758 | 30,189 |
| Spans | 13 and 3 | 16 |
| Spans in the kit | 673 | 673 |
| Budget entries in the kit | 51 | 53 |
| Fast-tier cases of `markdown`, `markdown-lint` and `changesets` | 6,445 | 6,460 |
| Hostile cases of `markdown` and `markdown-lint` | 67 + 60 = 127 | 127 |
| Upgrade-ledger entries | 237 | 240 |

The merge commit touched 746 files, almost all of them moves. The commits after it changed 176. Outside the package itself, 3 files imported `markdown-lint`: 2 in `changesets` and `lib/benchmark/worker.mjs`. The entries are `0238` to `0240`.

Each size is rolldown, then esbuild. "Before" is `@effected/markdown-lint`, from the entry named.

| Member, after | Before | After, root | After, subpath |
| --- | --- | --- | --- |
| `MarkdownLint.lint` | 132,045 / 136,493, `.` | 124,749 / 136,281 | 124,742 / 128,898 |
| `MarkdownlintAdapter.fromRules` | 121,486 / 125,705, `.` | 121,395 / 125,613 | 121,395 / 125,461 |
| `LintRules.MD001` | 5,889 / 5,608, `./rules` | 5,903 / 223,921 | 5,889 / 5,608 |
| `LintRules.all` | 220,136 / 223,264, `./rules/all` | not measured | 220,142 / 223,080 |
| `MarkdownlintConfigFile.read` | 107,011 / 111,992, `./config` | not listed | 104,971 / 110,044 |

`Markdown.parse` is 100,216 / 119,871 from the root and 100,215 / 104,674 by subpath, within 6 bytes of its size after the conversion above, and holds no string of a rule or of the linter.

## What it rules in or out

- **Rolldown gains at the root with no change of import path.** A parse fell by 14% and a stringify through `Markdown` by 88%, because the static-only class that brought the parser is gone.
- **esbuild keeps a whole namespace through the root.** `Markdown.stringifyResult` is 119,881 bytes from the root and 14,172 by subpath, and `MarkdownNode.Text` 7,521 and 516. A consumer on esbuild imports the module subpath.
- **`applyAll` costs more bytes and far less time.** The bundle grew by 248 bytes under rolldown with the refusal of an edit outside the text, and its work now grows with the edits and not with their square.
- **A full-depth property can be red on an old defect in one run of a few.** One green run of it said little.

- **The merge cost a consumer of the parser nothing.** Its bundle is the size it was to within 6 bytes, with 53 rules and two lint hosts now in the package. This backs [the merge decision](../decisions/markdown-lint-in-markdown.md).[^lint-decision]
- **One rule named through the root costs an esbuild consumer every rule.** It is 223,921 bytes against 5,608 by subpath, so the README and the skill page tell a consumer to import `LintRules` by its subpath.
- **The conversion trimmed the linter under rolldown by 6%.** The functions of the old static-only class are separate exports, so the bundle of `MarkdownLint.lint` no longer holds `lintEffect`.

Not measured: build time, the size of the published package, any consumer outside this repository, bundlers other than rolldown and esbuild, and the time the work took.

[^codemod]: `lib/scripts/convert-imports.ts`: its header and what the command prints.
[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header, `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the entries at `79103bdbc` and after.
[^growth]: `packages/markdown/__test__/apply-all.hostile.test.ts`.
[^property]: `packages/markdown/__test__/outline.property.test.ts`.
[^ledger]: `plugin/skills/upgrade/references/ledger`: the files `0232` to `0235`.
[^pull-1900]: <https://github.com/spencerbeggs/effected/pull/1900>
[^lint-decision]: [Markdown lint in markdown](../decisions/markdown-lint-in-markdown.md).
