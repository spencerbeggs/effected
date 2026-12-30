---
id: "0204"
title: "yaml: the formatter keeps a blank line at a tag, an anchor and the indicator of an item"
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

- `YamlFormat.format` keeps the blank line below a comment where a tag or an anchor stands between it and the next comment: `# h`, a blank line, `!!map`, `# own` and `b: 1`. With `sortKeys` that comment is the header, and it stays at the top. It moved with the first entry.
- It keeps the blank line below a comment above the `-` of a list item with no value on that line.
- It keeps a blank line above a list item with no value, or with its value on the next line: `- b`, a blank line, `-` and `- d`.
- `YamlFormat.modify` and `YamlDocument.stringify` write such a text the same way.
- The search finds the code that uses the package. Format the YAML files that are checked in once with this version, and update a snapshot that holds such a text.
