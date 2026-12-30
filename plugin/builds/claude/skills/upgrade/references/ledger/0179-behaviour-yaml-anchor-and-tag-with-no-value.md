---
id: "0179"
title: "yaml: an anchor and a tag with no value are written once each, the anchor first"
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

- `YamlFormat.format` and `YamlDocument.stringify` write `! &x` with nothing behind it as `&x !`, as they write the two in front of a value. In a list or a mapping they kept the tag in front. In a document with a `---` they wrote both twice: `--- ! &x` came back as `--- &x ! ! &x`, which is no YAML.
- The search finds the code that uses the package. Update a snapshot that holds a tag and an anchor with no value. In a file that was formatted before, look for a line that starts with `--- &` and names its anchor or its tag again, and take the second pair out.
