---
type: Decision
title: The kit's markdown lint reads markdownlint's own configuration model, not markdownlint-cli2's
description: "The rule set, config model and config reader of @effected/markdown's lint target markdownlint's configuration object and .markdownlint.{jsonc,json,yaml,yml} files; .markdownlint-cli2.* files, customRules, overrides, globs and formatters are the consuming tool's concern. A separate @effected/markdownlint package and consumer-side config reading were rejected."
status: draft
tags:
  - architecture
  - compat
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-11-23T00:00:00Z
    title: "Owner rulings on the markdownlint rule set: approach A, no cli2 compatibility, the fold deferred"
  - id: okfit-435
    resource: https://github.com/spencerbeggs/okfit/issues/435
    title: "Epic: markdown linting through okfit, on a shared analysis layer"
  - id: config-file-tests
    resource: ../../packages/markdown/__test__/lint/config-file.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T22:13:34Z
x-okfit-integrity:
  generated:
    body: 7999407ac66e679a
---

# The kit's markdown lint reads markdownlint's own configuration model, not markdownlint-cli2's

## Context

okfit wants to lint markdown style itself and stop running
markdownlint-cli2[^okfit-435]. That needs three things from the kit: the
built-in markdownlint rules written over kit trees, markdownlint's
configuration resolved as markdownlint resolves it (rule settings,
enable and disable, severity, inline comments), and a reader for the
configuration files a repository already has. A consumer should hand the
kit a markdown file and the project's configuration and get the findings
markdownlint would give.

Two configuration formats exist. markdownlint's own is one object (rule
and tag keys, `default`, `extends`), stored in `.markdownlint.jsonc`,
`.json`, `.yaml` or `.yml`. markdownlint-cli2 wraps it in its own options
files (`.markdownlint-cli2.jsonc`, `.yaml`, `.cjs`, `.mjs`), which add
globs, ignores, `customRules`, per-glob `overrides`, output formatters and
a `config` key holding markdownlint's object.

## Decision

- **The target is markdownlint's configuration model.** `LintConfig`,
  `InlineDirectives` and the host options `config` and `noInlineConfig`
  model markdownlint's object and inline comments, and
  `MarkdownlintConfigFile` reads only `.markdownlint.jsonc`, `.json`, `.yaml` and `.yml`, with
  their `extends` chains[^owner-ruling].
- **Discovery follows markdownlint-cli2's walk**, because that is how a
  repository's configuration is found today: the nearest directory with a
  supported file decides, a farther one is replaced rather than merged, and
  `extends` composes within that file's own chain[^config-file-tests]. The
  files the walk reads are markdownlint's, never cli2's.
- **The reader is one module, apart from everything pure.** The
  configuration model and the rule set do no IO, and `MarkdownlintConfigFile`
  alone requires `FileSystem` and `Path`: one package spanning two tiers, as
  `config-file` and `jsonl` already do. Which package that is, is [its own
  decision](markdown-lint-in-markdown.md).

## Alternatives rejected

- **Reading `.markdownlint-cli2.*` files.** It would pull a runner's
  concerns into the kit (globs, ignores, module-specifier `customRules`,
  formatters) and executing `.cjs` and `.mjs` configs, which a library
  reading files through `FileSystem` cannot do. The cost is a one-time move
  per repository, which is cheaper than modelling a second format forever.
- **A separate `@effected/markdownlint` package for the rules and the
  config.** Cleaner tiers, but a 56th package beside a confusingly similar
  name, and the kit's rule shape is already markdownlint-shaped.
- **Leaving configuration reading to each consumer.** The smallest kit
  change, but every consumer would rewrite discovery and `extends` and they
  would drift apart.

## Consequences

- Each repository moves its cli2 rule block into a `.markdownlint.jsonc`
  once. Until it does, a directory holding only cli2 or JavaScript configs
  is skipped and reported in `MarkdownlintConfigFile.Resolved.skipped`, and a file named
  directly or by `extends` that the reader cannot load fails `unsupported`.
- cli2's `overrides`, `customRules`, globs, ignores and formatters are the
  consuming tool's concern. A consumer passes its own `LintRule`s to the
  host and merges its own per-glob overrides onto the resolved
  configuration.
- This decision first deferred folding the lint into `@effected/markdown`.
  [That fold is made](markdown-lint-in-markdown.md), with the reader on its own
  subpath.

[^owner-ruling]: Conversation with the repository owner, 2026-11-23: approach A (one package, split by subpath), no markdownlint-cli2 compatibility, and the fold into `@effected/markdown/lint` deferred at that time.
[^okfit-435]: <https://github.com/spencerbeggs/okfit/issues/435>
[^config-file-tests]: `packages/markdown/__test__/lint/config-file.test.ts`.
