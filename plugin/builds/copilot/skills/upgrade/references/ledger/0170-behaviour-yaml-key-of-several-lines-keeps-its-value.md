---
id: "0170"
title: "yaml: a key of several lines is written so that it reads back"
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

- A mapping key that is a string of several lines, in a plain or a single-quoted node, is written behind a question mark as a block scalar (`? |-`) whose text stands two columns in. It stood four columns in.
- Where the string starts with a space or a line break the header names its indentation, `|2-`, and the two columns too many became a part of the key: a space, `p` and a further line `q` read back with three spaces, and `q` with two. `YamlDocument.stringify` did so for a tree built in code.
- `YamlFormat.format` writes such a key from a file in the same way. It returned the text of such a file unchanged, since a quoted key of several lines was refused.
- The search finds the code that uses the package. Update a snapshot that holds such a key.
