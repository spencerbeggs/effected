---
id: "0048"
title: "yaml: a rule's LintContext is YamlLintContext"
kind: breaking
shows: typed
applies:
  "@effected/yaml": ">=0.36.0"
detect: ["(^|[^A-Za-z])LintContext([^A-Za-z].*)?from [\"']@effected/yaml[\"']"]
exclude: ["*.md"]
closes: ["#1835"]
changesets: ["yaml-lint-context-rename", "breaking-floor-effected-app", "breaking-floor-effected-config-file", "breaking-floor-effected-markdown"]
---

- `@effected/yaml` renames the `LintContext` interface, the argument of a `YamlRule`'s `check` and `infer`, to `YamlLintContext`. Rename the import and each annotation in a custom YAML rule. The shape is unchanged, and nothing changes at run time.
- `LintContext` from `@effected/markdown-lint` keeps its name.
- The pattern finds single-line imports. Read every multi-line import from `@effected/yaml`.
