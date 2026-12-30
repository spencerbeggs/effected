---
id: "0176"
title: "yaml: an empty line of a block scalar in a nested mapping or list is written with no spaces"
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

- `Yaml.stringify` writes the empty lines of a string of several lines as empty lines at every depth. In a mapping inside a mapping, and in a mapping or a list inside a list, it wrote the spaces of the outer indentation on them: `{ k: { a: "p\n\nq" } }` had two spaces between `p` and `q`. The value read back is the same.
- The search finds the code that uses the package. Update a snapshot of such a text, and expect one diff that only removes trailing spaces from a file the code writes again.
