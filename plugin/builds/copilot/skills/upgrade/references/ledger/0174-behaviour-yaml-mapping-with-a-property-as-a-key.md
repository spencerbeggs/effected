---
id: "0174"
title: "yaml: a mapping with an anchor or a tag as a key is written behind its question mark"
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

- `YamlFormat.format` and `YamlDocument.stringify` indent the entries of a mapping that is a key by two columns when an anchor or a tag stands behind the `?`. They wrote them at the column of the `?`, so `? !!map`, `a: 1`, `: c` read back as a mapping with an empty key and the key `a`, or was refused.
- A list as a key keeps the column of the `?`, where it reads back.
- The search finds the code that uses the package. Update a snapshot that holds such a key. In a file that was formatted before, look for a `? &` or a `? !` with nothing else on the line and an entry at the same column below it, and indent the entries of the key.
