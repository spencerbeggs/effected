---
id: "0194"
title: "yaml: applying many edits takes time in proportion to the text"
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

- `YamlEdit.applyAll`, and so `YamlFormat.formatToString`, `YamlFormat.modifyToString` and `YamlLint.fixResult`, take time linear in the text and its edits. Each edit cost the length of the text: a run of 64,000 comment lines whose indent changed took seconds. The result is the same text.
- The search finds the code that uses the package. Nothing has to change. A limit on the size of an input that was set for this cost can go.
