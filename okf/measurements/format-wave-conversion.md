---
type: Measurement
title: Converting toml and yaml cut a one-member bundle by about a seventh under rolldown, and the fixes made beside it filled 125 upgrade-ledger entries
description: "Measured 2026-12-30 on toml and yaml: reading a value from the root fell from 30,515 to 25,987 bytes in toml and from 106,974 to 92,261 in yaml under rolldown and grew by 220 and 944 under esbuild; the codemod rewrote 33 of 34 files, the span count stayed at 673, and of the 127 upgrade-ledger entries written, 2 are the conversions, 8 the seven outcomes of yaml's evaluation, 7 the first further defects, 81 the reader and 29 the writer and the formatter."
status: draft
stale_after: 2027-06-30T00:00:00Z
tags:
  - architecture
  - bundle
sources:
  - id: wave-records
    resource: the implementation and review records of the yaml fixes and the two conversions, kept beside the plan and not committed, 2026-12-30
    last_modified: 2026-12-30T00:00:00Z
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
  - id: codemod
    resource: ../../lib/scripts/convert-imports.ts
  - id: ledger
    resource: ../../plugin/skills/upgrade/references/ledger
generated:
  by: okfit/claude-code
  at: 2026-12-30T14:26:29Z
x-okfit-integrity:
  generated:
    body: dbe856bbfa643ed8
---

# Converting toml and yaml cut a one-member bundle by about a seventh under rolldown, and the fixes made beside it filled 125 upgrade-ledger entries

## Inputs

Two format packages, converted to [the module shape](../conventions/module-shape.md) by the steps of [the runbook](../runbooks/convert-a-package.md) as [the leaf wave](leaf-wave-conversion.md) had left it.[^wave-records] The defects that [the evaluation of `yaml`](../decisions/yaml-against-core-yaml.md#defects-found-in-the-kit-package) lists were fixed before the packages converted. The checks written for those fixes found more defects in its reader, writer and formatter, and those were fixed on both sides of the conversions: ledger entries `0085` and `0088` to `0092` before `toml` converted, and `0093` to `0204` after `yaml` had.

| Package | Modules | Conversion commits, by subject |
| --- | --- | --- |
| `toml` | 8: `Toml`, `TomlDateTime`, `TomlDiagnostic`, `TomlDocument`, `TomlEdit`, `TomlFormat`, `TomlNode`, `TomlVisitor` | `refactor(toml)!: make the document, edit, format and visitor modules plain functions`, `refactor(toml)!: publish the TOML modules as namespaces` |
| `yaml` | 9: `Yaml`, `YamlDiagnostic`, `YamlDocument`, `YamlEdit`, `YamlFormat`, `YamlLint`, `YamlNode`, `YamlToken`, `YamlVisitor` | `refactor(yaml): declare what the engine builds under src/internal`, `refactor(yaml)!: publish the YAML modules as namespaces` |

Neither has a special entry or a subpath-only module.

## Method

- **Sizes** are minified bytes of a consumer of one member, bundled from the built package with `effect` external, as `pnpm bundle:budgets` measures them.[^bundle-budgets] "Before" is the size at the commit the conversion started from, so for `yaml` it holds the fixes of `0078` to `0085` and `0088` to `0092` and not the later ones. "After" is the size when the package had converted.
- **Codemod counts** are what `pnpm convert:imports` printed.[^codemod] The run for `toml` covered `packages`, `lib`, `__test__` and `scratchpad`; the records do not state the paths for `yaml`.
- **Spans** are the count `pnpm spans:check` prints.
- **Ledger counts** come from the `kind` field of entries `0078` to `0204`, read by a script on 2026-12-30.[^ledger]
- **Findings** are those of the first review of each piece of work. A fix round is one set of corrections, and each round was reviewed again.
- **The oracle** is the `yaml` npm package, version 2.9.1.

The sizes at the end of the fixes and the ledger counts were taken for this page. Every other figure was read from the records of the work and not measured again.

## Results

### The codemod

| Package | Listed | Rewritten | Untouched | Refused |
| --- | --- | --- | --- | --- |
| `toml` | 6 | 6 | 18 | 0 |
| `yaml` | 28 | 27 | 41 | 1 |

The refused file is a test of `pnpm` that spied on `YamlLint.observe`. It was changed by hand.

### Files changed by hand outside the converted package

| Package | Files, and why |
| --- | --- |
| `toml` | the `subpaths.test.ts` of `config-file` and of `markdown`, which hold the specifier as a string; after the review, TSDoc and the skill page of `source` and the README of `markdown`, which used old names |
| `yaml` | the refused test; `PnpmWorkspaceFile.ts` in `pnpm`, which read a static that became a member of the module; the two `subpaths.test.ts`, and a reachability test of `github-actions`, which hold the specifier as a string; one root test, which loads the source index of the package and calls it by its old names; comments in `config-file`, `source`, `markdown-lint`, `markdown` and `toml` |

Both conversions also changed skill pages, construct annotations, budgets, test registrations, concepts of this bundle and context files. No total was recorded.

### Sizes of the reading member

| Consumer | rolldown before | rolldown after | esbuild before | esbuild after |
| --- | --- | --- | --- | --- |
| `toml`, `Toml.parse` from the root | 30,515 | 25,987 | 30,111 | 30,331 |
| `toml`, `parse` from `./Toml` | none | 25,987 | none | 25,657 |
| `yaml`, `Yaml.parse` from the root | 106,974 | 92,261 | 108,082 | 109,026 |
| `yaml`, `parse` from `./Yaml` | none | 92,261 | none | 93,430 |

"None" means the subpath did not exist. After the later fixes, `pnpm bundle:budgets` prints 25,980 and 30,301 for the root of `toml`, 25,980 and 25,641 for `./Toml`, 92,815 and 109,143 for the root of `yaml`, and 92,815 and 93,420 for `./Yaml`, rolldown first.

### Sizes of the other members

Each cell is rolldown, then esbuild.

| Member | Before, root | After, root | After, subpath |
| --- | --- | --- | --- |
| `TomlDocument.parse` | 27,820 / 26,688 | 26,690 / 26,634 | 26,690 / 26,262 |
| `TomlFormat.format` | 47,271 / 47,018 | 20,609 / 45,658 | 20,611 / 20,221 |
| `TomlFormat.modify` | 47,271 / 47,018 | 36,917 / 45,658 | 36,914 / 36,645 |
| `TomlVisitor.visit` | 26,458 / 25,260 | 25,459 / 25,191 | 25,449 / 25,048 |
| `TomlEdit.applyAll` | 578 / 541 | 476 / 758 | 476 / 433 |
| `TomlDateTime.LocalDate` | 819 / 750 | 819 / 1,848 | 819 / 750 |
| `TomlDiagnostic.TomlDiagnostic` | 3,217 / 3,193 | 1,134 / 3,448 | 1,134 / 1,026 |
| `TomlNode.TomlString` | 3,591 / 232 | 3,591 / 3,825 | 3,591 / 232 |
| `Yaml.parseResult` | 106,980 / 108,088 | 91,456 / 109,032 | 91,456 / 92,615 |
| `Yaml.stringify` | 106,978 / 108,086 | 13,238 / 109,030 | 13,238 / 13,457 |
| `YamlDocument.parse` | 116,211 / 117,504 | 114,965 / 117,593 | 114,959 / 116,438 |
| `YamlFormat.format` | 128,135 / 129,814 | 111,063 / 129,742 | 111,097 / 112,881 |
| `YamlFormat.modify` | 128,135 / 129,814 | 124,720 / 129,742 | 124,743 / 126,247 |
| `YamlLint.lint` | 142,630 / 143,545 | 115,687 / 142,119 | 115,676 / 116,923 |
| `YamlLint.Diagnostic` | 941 / 789 | 553 / 142,125 | 553 / 458 |
| `YamlVisitor.visit` | 92,490 / 93,579 | 92,053 / 93,330 | 92,053 / 93,187 |
| `YamlToken.tokenizeResult` | 15,612 / 15,954 | 15,445 / 16,092 | 15,445 / 15,793 |
| `YamlEdit.applyAll` | 586 / 549 | 407 / 766 | 407 / 409 |
| `YamlDiagnostic.YamlDiagnostic` | 3,716 / 3,663 | 1,268 / 3,950 | 1,268 / 1,144 |
| `YamlNode.YamlScalar` | 5,485 / 4,775 | 5,485 / 5,133 | 5,485 / 4,775 |

### Budgets

All four entries are new, because neither package had a budget.[^budgets] Each `absent` marker was seen to fail on a member that uses its code.

| Entry | rolldown | esbuild |
| --- | --- | --- |
| `toml` root | 26,500 | 31,000 |
| `toml` `./Toml` | 26,500 | 26,500 |
| `yaml` root | 93,000 | 110,000 |
| `yaml` `./Yaml` | 93,000 | 94,000 |

### Spans, literals and behaviour of the conversions

The span count was 673 before and after both. The literals of the changed source differ only in import specifiers, and in one message of `yaml` that names a renamed function. The old and the new build were run on the same texts:

- `toml`: 685 texts, 13,668 results, none different.
- `yaml`: 729 texts, 32,627 operations, none different once the renamed function in that message is read as its old name.

### The seven outcomes of the evaluation

| Outcome | Ledger | What the sweep covered |
| --- | --- | --- |
| A plain value keeps the characters at its ends | `0078`, `0085` | every one of 65,534 code units at 6 positions, 393,204 comparisons with the oracle; the old code differed on 19 characters. 226,176 round trips through the writer |
| A date is written, and a value with no YAML form refused | `0079` | no sweep; tests of each kind of value |
| A mapping or a list as a key is refused | `0080` | no sweep; tests of each form |
| A second document is refused | `0081` | 1,900 YAML texts of this repository, read before and after: 79 differ when read as one document and 29 when read as a stream, no configuration file among them |
| The header comment stays when the first key is removed | `0082` | no sweep; tests of each place |
| A structural edit keeps CRLF and the header | `0083`, `0092` | generated edits, each compared with its LF twin; 532 of 1,424 failed before the reader accepted a blank CRLF line in a flow collection |
| One error past the nesting limit | `0084` | 6,000 random deep shapes: none with several nesting errors, none that threw |

### What the sweeps found beyond them

The wave wrote 127 ledger entries: 66 breaking, 54 changes of behaviour and 7 security.

| Work | Entries | Breaking | Behaviour | Security |
| --- | --- | --- | --- | --- |
| The seven outcomes, and the writer's quoting | `0078` to `0085` | 3 | 5 | 0 |
| The two conversions | `0086`, `0087` | 2 | 0 | 0 |
| First defects found by the sweeps | `0088` to `0094` | 0 | 6 | 1 |
| The reader | `0095` to `0175` | 59 | 16 | 6 |
| The writer and the formatter | `0176` to `0204` | 2 | 27 | 0 |

By the titles, 39 of the reader's 59 breaking entries refuse text that was read. The rest read a value in another way or accept text that was refused. The seven security entries are texts that took quadratic time or overflowed the stack.

- **The reader against the oracle.** The first round of its fixes compared 687,277 distinct texts and the second 930,056. The reviewer's own 1,290,000 texts showed no regression at the end. In the first round 395 texts read as the oracle does before the fixes and not after them; each follows a production of the specification.
- **The reader against real files.** In 6,856 YAML files (89.6 MB, 391 pnpm lockfiles and 591 workflows among them) no sound file was newly refused.
- **The writer and the formatter.** 629,104 texts, 349,199 of them valid, gave no text that failed to read back, changed a value or was formatted differently a second time. The review then found four shapes that did, and they were fixed. The last round formatted ranges of 481,384 texts, 329,078 of them valid; 438 had an entry not written as the formatted text has it, and a sample of those holds some correct output that the comparison misread.
- **Formatting a range** of 200,000 entries takes 5.6 seconds, where it took 24. One of 12,000 takes 340 milliseconds, where it took 113.
- **The suites at the end:** `yaml` 2,808 tests, its hostile tier 50, the yaml-test-suite harness 1,226 with empty skip maps, and the root project 773, all passing.

### Review findings

| Work | Critical | Important | Minor | Fix rounds |
| --- | --- | --- | --- | --- |
| The five outcomes that lose data | 0 | 4 | 9 | 1 |
| The other two outcomes | 1 | 1 | 5 | 1 |
| `toml` | 0 | 1 | 4 | 1 |
| `yaml` | 0 | 3 | 5 | 1 |
| Flow comments and long trivia | 0 | 0 | 5 | 0 |
| The reader | 1 | 3 | 3 | 3 |
| The writer and the formatter | 1 | 6 | 8 | 2 |

The re-reviews of the reader found 2 Critical and 4 Important more, and those of the writer 1 Important. The Critical ones of the first reviews were all in fixes of `yaml`:

- An edit of a CRLF file could write a text the kit could not read, and `PnpmWorkspaceFile` then wrote the file again without its comments.
- The reader cut a plain value that goes on through an indicator line when an entry with an empty key follows.
- `modify` lost the comment of an empty list item.

The two conversions had none. Their Important findings were old names in text that consumers read, a budget marker that did not see the lint rules, and a ledger entry's text.

### Open at the time of measurement

- Two of the three growth checks for formatting a range also pass on the code before the fix they guard.
- The limit of eight levels to which `format` opens an entry of a range is not in its TSDoc.
- `PnpmWorkspaceFile` keeps the inner comment of a map it replaces whole when the map sits under a number key, and ledger entry `0202` says more of `write` than is true for such keys and for a flow map or a scalar on the line below a comment.
- `YamlNode.find` matches string keys only.
- `YamlFormat.modify` reads an empty string as list index 0 and accepts a fractional index.
- The reader accepts a line of closing brackets and commas at any column, and a tab on a blank line inside a plain scalar, in a flow collection and in an explicit key.
- `applyAll` in `jsonc`, `toml` and `markdown` rebuilds the text once for each edit. This was read in the source and not timed.
- `long-trivia.test.ts` can pass its time limit of 5 seconds on a loaded machine.

### Final fix wave, 2026-12-30

A review of the whole branch followed. Its fixes are ledger entries `0205` to `0212`, 3 breaking and 5 changes of behaviour, and closed the first five items of the list above, the one on `applyAll` for `jsonc` and `toml`, and these. Commits by subject:

- `fix(yaml): find a node by the path modify edits it at`: one lookup of keys and list indices for `find`, `pathOf` and `modify`. It also drops the inner comment of a map under a number key in `PnpmWorkspaceFile`.
- `fix(yaml): keep the line ends of a text when a range of it is formatted` and `perf(yaml): look for the line ends of a text once when a range is formatted`: a range of a CRLF text came back with LF. The bound of eight rounds is in the TSDoc.
- `perf(toml,jsonc): apply many edits in one pass over the text`: four times the edits cost 12 to 63 times as much before. `markdown` still rebuilds the text for each edit.
- `fix(yaml): make no edits when the key to remove is not there`.
- `refactor(yaml)!: take the text first in YamlDiagnostic.fromRaw`: the order `toml` and `markdown` have.
- `fix(yaml): give a tagged scalar of the wrong form no plain value`: `!!int 7x` is refused where a plain value is read. It read as a string.
- `docs(plugin): find the changed functions in the yaml ledger entries`: 20 entries searched for every import of the package.
- `fix(yaml): name a key in the path of a visitor event as modify takes it`.
- `refactor(yaml): remove engine code that nothing calls` and `refactor(yaml): map the stringify options onto the engine in one place`.
- `fix(pnpm): refuse a workspace file over text that does not read` and `docs(yaml): say which line end is written on a tie`.
- `test(yaml): fail the range growth checks where each refused edit costs a format`: two of the three checks passed on the slow code, because at most 128 edits are tried and the cost past that is linear. They grow by the number of entries below that bound now.

Reading a value with `yaml` costs 93,635 bytes under rolldown after this wave, from 92,815. Most of it is the lookup of a key by its name, which every node now holds, and the check of a tagged scalar. The four budgets of `yaml` went up for it, to 94,500 and 110,500 for the root and 94,500 and 95,000 for `./Yaml` (`fix(yaml): raise the bundle budgets for the key lookup and the tag check`).

## What it rules in or out

- **Rolldown gains at the root, with no change of import path.** Reading a value fell by 15% in `toml` and 14% in `yaml`. Writing gains most, because it needs no reader: `Yaml.stringify` fell by 88%.
- **A root namespace costs an esbuild consumer the whole module, and a small member shows it most.** `YamlLint.Diagnostic` is 142,125 bytes from the root and 458 from its subpath. Against the old flat import, reading a value grew by 220 bytes in `toml` and 944 in `yaml`.
- **A node class does not shrink.** Its bundle is the same before and after under rolldown, and the same by subpath as by the old flat import under esbuild.
- **The defects of a conversion are still in names, prose and generated files.** No reviewer found one in the logic of a converted function, and the comparison of the builds agrees.
- **Tests that agree with the oracle on ordinary texts do not show a reader right.** The harness passed in full before the wave, and 59 breaking corrections of the reader followed. Generated texts found them.
- **A fix of the reader needs a comparison with the code before it, not only with the oracle.** All five Critical findings, the re-reviews' two included, were texts that the code before the fix handled and the fixed code did not, while the package's own tests passed.

Not measured: build time; the size of the published packages; the reading speed after the fixes against the evaluation's; any consumer outside this repository; bundlers other than rolldown and esbuild; and the time the work took.

[^wave-records]: The implementers' and reviewers' records of the yaml fixes and the two conversions, 2026-12-29 and 2026-12-30.
[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header, `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the entries of the two packages.
[^codemod]: `lib/scripts/convert-imports.ts`: its header and what the command prints.
[^ledger]: `plugin/skills/upgrade/references/ledger`: the files `0078` to `0204`.
