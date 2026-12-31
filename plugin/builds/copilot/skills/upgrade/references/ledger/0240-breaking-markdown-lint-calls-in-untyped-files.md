---
id: "0240"
title: "markdown-lint: calls have new names, and a JavaScript markdownlint config that makes one fails when it loads"
kind: breaking
shows: behavioural
applies:
  "@effected/markdown": ">=0.47.0"
detect: ["(^|[^A-Za-z0-9_.])(MarkdownlintAdapter[.]rules?|MarkdownlintConfigFile[.]resolve|LintConfig[.](effective|key)|PositionMapping[.](of|edit)|(LintRule|LintDiagnostic|LintFixInfo)[.]make)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.])(new|instanceof)[[:space:]]+(LintRule|LintDiagnostic|LintFixInfo)([^A-Za-z0-9_.]|$)"]
exclude: ["*.md"]
---

- A `.markdownlint-cli2.mjs`, or a rule file in JavaScript, is not typechecked. With the new specifier of entry 0238 and the old call, it fails when it loads: `MarkdownlintAdapter.rules is not a function`. Change each hit:

| Was | Is |
| --- | --- |
| `MarkdownlintAdapter.rules(rules)`, `MarkdownlintAdapter.rule(rule)` | `MarkdownlintAdapter.fromRules(rules)`, `MarkdownlintAdapter.fromRule(rule)` |
| `LintRule.make({ ... })` | `LintRule.LintRule.make({ ... })` |
| `LintDiagnostic.make({ ... })`, `LintFixInfo.make({ ... })` | `LintDiagnostic.LintDiagnostic.make({ ... })`, `LintDiagnostic.FixInfo.make({ ... })` |
| `new LintRule(...)`, `new LintDiagnostic(...)`, `new LintFixInfo(...)`, and `instanceof` of the three | the same with `LintRule.LintRule`, `LintDiagnostic.LintDiagnostic`, `LintDiagnostic.FixInfo` |
| `MarkdownlintConfigFile.resolve(path, { root })` | `MarkdownlintConfigFile.load(path, { root })` |
| `LintConfig.effective(config, rules)`, `LintConfig.key(rule)` | `LintConfig.resolve(config, rules)`, `LintConfig.ruleKey(rule)` |
| `PositionMapping.of(source)`, `PositionMapping.edit(edit)` | `PositionMapping.fromSource(source)`, `PositionMapping.makeEdit(edit)` |

- The import is a namespace: `import * as MarkdownlintAdapter from "@effected/markdown/MarkdownlintAdapter"`. With `import { MarkdownlintAdapter }` from that subpath the file does not load, because the module has no export of its own name.
- `customRules: MarkdownlintAdapter.fromRules(ChangesetLint.defaults)` is how `@effected/changesets/lint`'s rules run in markdownlint-cli2.
- In TypeScript the typecheck reports each of these. A hit on a `LintRule`, `LintDiagnostic`, `LintConfig` or `PositionMapping` of your own is not one: leave it.
- No pattern finds `rules` imported from `@effected/markdown-lint/rules/all` where it is used. It is `all` of `@effected/markdown/LintRules`, and entry 0238's search finds the import.
