---
id: "0184"
title: "yaml: the comment at the top of a document stays there when the keys are sorted"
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

- `YamlFormat.format` and `YamlDocument.stringify` with `sortKeys: true` keep the comment above the first entry of the document at its top. It moved with the entry that stood below it: `# h`, `b: 1` and `a: 2` came back with the header between `a` and `b`. The comment above any other entry moves with that entry, as before.
- The search finds the code that uses the package. Update a snapshot of a sorted document with a header. In a file that was sorted before, look for the header above the entry that was first then.
