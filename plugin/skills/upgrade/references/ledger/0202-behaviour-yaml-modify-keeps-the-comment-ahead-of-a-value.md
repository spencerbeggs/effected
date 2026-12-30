---
id: "0202"
title: "yaml: modify keeps the comment between a key and the value it replaces"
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

- `YamlFormat.modify` keeps a comment between a key and its value when it writes another value for the key: `k:`, `# c` and `- x`, with `7` at `["k"]`, gives `k:`, `# c` and `7`. It came back as `k: 7`.
- A comment behind an explicit key stays with the key too: `? x # c` and `: q`.
- The comment above an item of a flow list stays where the item gets another value, also above the first one (`[`, `# x` and `a]`) and above an entry without braces (`[a: 1]`).
- A comment inside a collection that is replaced still goes with it.
- `PnpmWorkspaceFile.write` of `@effected/pnpm` does what it did: a map it replaces whole takes the comments above its first entry along.
- The search finds the code that uses the package. Remove a workaround that puts such a comment back; code that relied on `modify` to drop it must remove the comment itself.
