---
id: "0184"
title: "yaml: the header of a document stays at its top when the keys are sorted"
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

- With `sortKeys: true`, `YamlFormat.format` and `YamlDocument.stringify` keep the header of the document at its top. The header is the first block of comments, where a blank line divides it from what is below. It moved with the entry that stood below it: `# h`, an empty line, `b: 1` and `a: 2` came back with the header between `a` and `b`.
- A comment directly above the first key, with no blank line between them, belongs to that key and moves with it, as it did. Nothing is lost by that; removing the key with `YamlFormat.modify` would lose the comment, so there it stays. So does one below the header: of `# h`, an empty line, `# the b` and `b: 1`, the second comment stays with `b`.
- The same holds below a `---` and below the line of a key, where the whole comment stayed at the top and stood above another entry than before.
- Above a `{` at the root the header is all that stands above the bracket. It is written inside the bracket, above the entry that comes first, and no longer between two entries.
- The search finds the code that uses the package. Update a snapshot of a sorted document with a comment above its first key. In a file that was sorted before, look for the header above the entry that was first then. To keep a comment at the top, put a blank line below it.
