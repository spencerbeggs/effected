---
type: Decision
title: The markdown lint lives in @effected/markdown
description: "The markdownlint-compatible rule shape, its two hosts, the ported rules and the config reader are modules of @effected/markdown and take its names; @effected/markdown-lint is gone with no shim, and the config reader's jsonc and yaml are optional peers behind its own subpath."
status: draft
x-okfit-supersedes: markdown-lint-package.md
tags:
  - architecture
  - bundle
  - compat
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-12-30T00:00:00Z
  - id: reach
    resource: ../../packages/markdown/__test__/lint/rules-metadata.test.ts
    title: "The test that no lint module but LintRules reaches a rule"
  - id: peers
    resource: ../../packages/markdown/__test__/integration/built-package.int.test.ts
    title: "The test that the root imports with no format engine installed"
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T22:54:32Z
x-okfit-integrity:
  generated:
    body: 994c88a4b6a23ff5
  verified:
    by: human:spencer
    at: 2026-12-31T23:03:36Z
    content: 1813c935f1b949ae
verified:
  - by: human:spencer
    at: 2026-12-31T23:03:36Z
---

# The markdown lint lives in @effected/markdown

## Context

[The earlier decision](markdown-lint-package.md) made the lint a package of its own so that the parser kept its own release cadence and only lint consumers paid for the markdownlint coupling. Every user of that package also installed [`markdown`](../modules/markdown.md), and [`changesets`](../modules/changesets.md) had to name both as peers. Under [the module shape](../conventions/module-shape.md) every module has a subpath of its own, so the module boundary gives what the package boundary did.

## Decision

The lint is modules of `@effected/markdown`, and `@effected/markdown-lint` is removed with no shim.[^owner] The merged code takes `markdown`'s names: its three spans are `effected.markdown.MarkdownLint.lint` and `effected.markdown.MarkdownlintConfigFile.read` and `.load`.

- `LintRules` exports each ported rule by name, with `all` and `uncovered`. No other lint module reaches a rule, and a test walks the imports to hold that.[^reach]
- `MarkdownlintConfigFile` is subpath-only. `@effected/jsonc` and `@effected/yaml`, which it parses with, are optional peers of `markdown`, as they are for the frontmatter codecs, so `import "@effected/markdown"` works where neither is installed.[^peers]

What the earlier decision says of the adapter stands: it matches markdownlint's custom-rule contract structurally, imports no markdownlint, counts lines over the whole source and reports a parse refusal as a finding.

## Alternatives rejected

- **Keep the package.** The light import comes from the subpath as well, and it cost a second manifest, release and catalog entry, and a second peer for every package that takes a caller's rule.
- **Make `jsonc` and `yaml` regular dependencies of `markdown`.** Every consumer of the parser would install two format engines for one reader it may never import.
- **A `rules` entry beside the modules.** A file that only re-exports is allowed for a module alone, so the rules would have two addresses or the rule files would be public modules, 53 of them.
- **A shim package that re-exports `markdown`.** It would keep a retired name alive for consumers that must change their import anyway.

## Consequences

Breaking for every importer of `@effected/markdown-lint`: the package, the specifiers and the span names change together. A fix to a rule now versions the parser's package. An importer of the root that keeps every module, rather than dropping unused ones, also carries the rules; a module subpath avoids it. A consumer of the config reader installs `@effected/jsonc` and `@effected/yaml` itself.

[^owner]: conversation with the repository owner
[^reach]: `packages/markdown/__test__/lint/rules-metadata.test.ts`
[^peers]: `packages/markdown/__test__/integration/built-package.int.test.ts`
