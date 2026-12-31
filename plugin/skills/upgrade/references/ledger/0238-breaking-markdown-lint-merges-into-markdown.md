---
id: "0238"
title: "markdown-lint: the package is gone, and @effected/markdown holds the lint, one namespace per module"
kind: breaking
shows: typed
applies:
  "@effected/markdown": ">=0.47.0"
  "@effected/changesets": ">=0.27.2"
  "@effected/pnpm-plugin-effected": ">=0.33.3"
detect: ["@effected/markdown-lint"]
exclude: ["*.md"]
renames:
  "@effected/markdown-lint": "@effected/markdown"
---

- `@effected/markdown-lint` has no new version and no shim, and the `effected` catalog no longer lists it. A manifest that asks for it as `catalog:effected` or `catalog:effected:peers` fails at install.
- In every `package.json`, replace `@effected/markdown-lint` with `@effected/markdown`, or remove it where `@effected/markdown` is already listed.
- Import each name from the module that has it, `import * as MarkdownLint from "@effected/markdown/MarkdownLint"`, and write it as the second table does. `MarkdownLint.lint(...)`, `.lintDocument`, `.lintEffect`, `.applyFixes` and `.fixReport`, `InlineDirectives.resolve`, `LintConfig.merge`, `PositionMapping.fromDocument` and `MarkdownlintConfigFile.read` keep their spelling.

| Old specifier | Names | New module |
| --- | --- | --- |
| `@effected/markdown-lint` | every name of the root | the module in the table below |
| `@effected/markdown-lint/rules` | `MD001` to `MD060` | `@effected/markdown/LintRules` |
| `@effected/markdown-lint/rules/all` | `rules`, `uncovered` | `@effected/markdown/LintRules` |
| `@effected/markdown-lint/config` | `MarkdownlintConfigFile`, `MarkdownlintConfigError`, `ResolvedLintConfig` | `@effected/markdown/MarkdownlintConfigFile` |

| Was | Is |
| --- | --- |
| `LintRule` (the class and its `make`), `LintCheck` | `LintRule.LintRule`, `LintRule.Check` |
| `LintContext`, `LintReport`, `LintFrontmatter` | `LintContext.LintContext`, `LintContext.Report`, `LintContext.Frontmatter` |
| `LintDiagnostic`, `LintFixInfo`, `LintRange` | `LintDiagnostic.LintDiagnostic`, `LintDiagnostic.FixInfo`, `LintDiagnostic.Range` |
| `LintConfigRecord`, `EffectiveLintConfig`, `LintSeverity` | `LintConfig.LintConfig`, `LintConfig.Effective`, `LintConfig.Severity` |
| `LintConfig.effective(config, rules)`, `LintConfig.key(rule)` | `LintConfig.resolve(config, rules)`, `LintConfig.ruleKey(rule)` |
| `InlineDirectivesResult` | `InlineDirectives.Result` |
| `PositionMapping` (the class), `LintEditLike` | `PositionMapping.PositionMapping`, `PositionMapping.EditLike` |
| `PositionMapping.of(source)`, `PositionMapping.edit(edit)` | `PositionMapping.fromSource(source)`, `PositionMapping.makeEdit(edit)` |
| `rules` | `LintRules.all` |
| `MarkdownLintOptions`, `MarkdownLintDocumentOptions`, `MarkdownLintFixOptions` | `MarkdownLint.Options`, `MarkdownLint.LintDocumentOptions`, `MarkdownLint.FixReportOptions` |
| `MarkdownLintFixReport`, `MarkdownLintWithheldFix`, `MarkdownLintWithheldReason` | `MarkdownLint.FixReport`, `MarkdownLint.WithheldFix`, `MarkdownLint.WithheldReason` |
| `MarkdownlintAdapter.rule`, `MarkdownlintAdapter.rules` | `MarkdownlintAdapter.fromRule`, `MarkdownlintAdapter.fromRules` |
| `MarkdownlintAdapterOptions`, `MarkdownlintRule`, `MarkdownlintRuleParams` | `MarkdownlintAdapter.Options`, `MarkdownlintAdapter.Rule`, `MarkdownlintAdapter.RuleParams` |
| `MarkdownlintOnError`, `MarkdownlintErrorInfo`, `MarkdownlintFixInfo` | `MarkdownlintAdapter.OnError`, `MarkdownlintAdapter.ErrorInfo`, `MarkdownlintAdapter.FixInfo` |
| `MarkdownlintConfigFile.resolve(path, { root })`, `ResolvedLintConfig` | `MarkdownlintConfigFile.load(path, { root })`, `MarkdownlintConfigFile.Resolved` |
| `MarkdownlintConfigError` | `MarkdownlintConfigFile.MarkdownlintConfigError` |

- `LintConfig` was both the class of functions and, as `LintConfigRecord`, the object's type. `LintConfig.LintConfig` is the type alone.
- The root of `@effected/markdown` lists each module but the last as a namespace: `import { LintRules, MarkdownLint } from "@effected/markdown"`. The root does not list `MarkdownlintConfigFile`. Import `LintRules` by its subpath, because esbuild keeps all the rules when one is named through the root.
- `MarkdownlintConfigFile` needs `@effected/jsonc` and `@effected/yaml`, which came with the old package and are optional peers of `@effected/markdown`. Add both to the manifest of a package that imports it. Without one, the import fails with `ERR_MODULE_NOT_FOUND`.
- `@effected/changesets/lint` needs `@effected/markdown` alone. Remove `@effected/markdown-lint` if you installed it only for that.
- A `LintRule` made with an old copy of the package is not one of the new class. Move every package that shares rules in one upgrade.
- The arguments, the results, the findings and the failures are unchanged, and so are `MarkdownlintConfigError`'s tag and every class's schema identifier: `LintDiagnostic.FixInfo` still says `LintFixInfo`. Entry 0239 has the new span names.
- The search matches a string too: a list of externals, a `vi.mock` and a `.markdownlint-cli2.mjs` are not typechecked, so read those hits. Entry 0240 finds the renamed calls in them.
