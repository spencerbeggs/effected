---
id: "0192"
title: "yaml: a comment of a document that holds nothing stays below the marker"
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

- A comment below the `---` of a document with no content is the `comment` of the `YamlDocument`, and `YamlFormat.format` writes it there. It was joined to `commentBefore` and written above the marker, where the next format of a stream gave it to the document before.
- A comment inside `{` and `}` or `[` and `]` with no entry, or behind the header of an empty block scalar, is the `comment` of the document when that node is its root, and is written below it.
- A comment between two `...` markers goes to the document above them. It went to the one below.
- A comment above a `...` stays above it. One below the last entry of a mapping or a list was written below the marker.
- No blank line is written between `...` and a comment behind it. It was written on one format and dropped on the next.
- The search finds the code that uses the package. Update a snapshot that holds such a comment, and code that reads `commentBefore` of a document with no content.
