---
id: "0190"
title: "yaml: a comment below a root collection that is indented deeper is kept"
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

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` keep a comment at the end of a text whose mapping or list is indented deeper than the comment, such as `# c` at the start of a line below an indented `a: 1`. The parser dropped it. It is in the `comment` of the document, as it is when the two stand at one column.
- The search finds the code that uses the package. Update a snapshot that holds such a comment. One that a format took out before is only in the history of the file.
