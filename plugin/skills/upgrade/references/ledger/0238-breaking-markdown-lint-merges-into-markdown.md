---
id: "0238"
title: "markdown-lint: the package is gone, and @effected/markdown holds the lint as modules"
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
- Replace each specifier. Import a name from the subpath of its module and the code that uses it stays as it is, `MarkdownLint.lint(...)` and `LintRule.make(...)` included:

| Old specifier | Names | New specifier |
| --- | --- | --- |
| `@effected/markdown-lint` | `LintRule`, `LintCheck` | `@effected/markdown/LintRule` |
| `@effected/markdown-lint` | `LintContext`, `LintFrontmatter`, `LintReport` | `@effected/markdown/LintContext` |
| `@effected/markdown-lint` | `LintDiagnostic`, `LintFixInfo`, `LintRange` | `@effected/markdown/LintDiagnostic` |
| `@effected/markdown-lint` | `LintConfig`, `LintConfigRecord`, `LintSeverity`, `EffectiveLintConfig` | `@effected/markdown/LintConfig` |
| `@effected/markdown-lint` | `InlineDirectives`, `InlineDirectivesResult` | `@effected/markdown/InlineDirectives` |
| `@effected/markdown-lint` | `MarkdownLint` and every `MarkdownLint…` type | `@effected/markdown/MarkdownLint` |
| `@effected/markdown-lint` | `MarkdownlintAdapter`, `MarkdownlintAdapterOptions`, `MarkdownlintRule`, `MarkdownlintRuleParams`, `MarkdownlintOnError`, `MarkdownlintErrorInfo`, `MarkdownlintFixInfo` | `@effected/markdown/MarkdownlintAdapter` |
| `@effected/markdown-lint` | `PositionMapping`, `LintEditLike` | `@effected/markdown/PositionMapping` |
| `@effected/markdown-lint/rules` | `MD001` to `MD060` | `@effected/markdown/LintRules` |
| `@effected/markdown-lint/rules/all` | `rules`, `uncovered` | `@effected/markdown/LintRules` |
| `@effected/markdown-lint/config` | `MarkdownlintConfigFile`, `MarkdownlintConfigError`, `ResolvedLintConfig` | `@effected/markdown/MarkdownlintConfigFile` |

- The root of `@effected/markdown` lists each of these modules but the last as a namespace, so from the root a name is written twice: `MarkdownLint.MarkdownLint.lint`, `LintRules.MD001`. The root does not list `MarkdownlintConfigFile`.
- `MarkdownlintConfigFile` needs `@effected/jsonc` and `@effected/yaml`, which came with the old package and are optional peers of `@effected/markdown`. Add both to the manifest of a package that imports it. Without one, the import fails with `ERR_MODULE_NOT_FOUND`.
- `@effected/changesets/lint` needs `@effected/markdown` alone. Remove `@effected/markdown-lint` if you installed it only for that.
- A `LintRule` made with an old copy of the package is not one of the new class. Move every package that shares rules in one upgrade.
- The arguments, the results, the findings and the failures are unchanged, `MarkdownlintConfigError`'s tag included. Entry 0239 has the new span names.
- The search matches a string too: a list of externals, a `vi.mock` and a `.markdownlint-cli2.mjs` are not typechecked, so read those hits.
