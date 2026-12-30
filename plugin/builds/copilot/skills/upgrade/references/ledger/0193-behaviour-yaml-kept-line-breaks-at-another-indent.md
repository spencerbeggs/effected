---
id: "0193"
title: "yaml: a block scalar of line breaks alone keeps its indentation indicator at another indent"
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

- `YamlFormat.format` and `YamlDocument.stringify` with an `indent` other than the one of the text keep the digit of a root `|2+` or `>2+` that holds nothing but line breaks, and write it for the new indent: `|4+`. They dropped it, and the comment below the scalar read back as its text.
- The search finds the code that uses the package. Update a snapshot that holds such a scalar.
