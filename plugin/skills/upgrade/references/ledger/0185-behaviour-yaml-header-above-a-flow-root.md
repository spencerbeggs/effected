---
id: "0185"
title: "yaml: the header above a flow collection stays above the comment of its first entry"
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

- With a header above a root `[` or `{` and a comment above the first entry inside it, `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` write the header first. They wrote the two the other way round: with `# h` above `[` and `# own` above its first item, removing that item left `# own` above `# h`.
- The search finds the code that uses the package. Update a snapshot that holds both comments.
