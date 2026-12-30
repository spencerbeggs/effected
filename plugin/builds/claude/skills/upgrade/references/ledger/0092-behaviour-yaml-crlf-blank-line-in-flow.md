---
id: "0092"
title: "yaml: a blank line inside a flow collection reads under CRLF, where a nested one was refused"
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

- A `[…]` or `{…}` under a key or a dash that held an empty line was refused in a CRLF file with `InvalidIndentation`. It reads as it does in an LF file now.
- `YamlFormat.modify` can write such a file itself when a blank line stands above a flow collection, and `PnpmWorkspaceFile.write` of `@effected/pnpm` dropped every comment of a CRLF `pnpm-workspace.yaml` with a blank line above a `catalog: { … }`. The comments stay now.
- Remove a step that turned CRLF into LF only so that such a file reads.
- A test that expects the refusal fails now. Content at or left of the column of the key is refused as before.
- The search finds the code that reads YAML.
