---
id: "0200"
title: "yaml: finalNewline false keeps the line breaks of the last value"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/lockfiles": ">=0.40.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|lockfiles|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- With `finalNewline: false`, `Yaml.stringify`, `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` still end the text in a line break where the last value is a `|+` or `>+` scalar that ends in an empty line: `- |+`, `x` and an empty line read back as `x` with two line breaks. The text ended one line break earlier and read back with one.
- Any other text ends without a line break, as before.
- The search finds the code that uses the package. Code that joins such a text with something else reads its end first, and adds no line break of its own to one that has it.
