---
id: "0175"
title: "yaml: a list at the column of its question mark is the key behind an entry that holds a list there"
kind: breaking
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

- `k:`, `- 1`, `?`, `- 2` and `: 3`, all at one column, is a mapping of `k` to `[1]` and of the list `[2]` to 3. It was refused with `UnexpectedToken`, and with `InvalidIndentation` under a key.
- A single `-` with nothing behind it on the line below the `?` is a list too: `a:`, `- 1`, `?` and `-`, or `? - 1`, `?` and `-`. It read as an empty key, with no error, and fails with `CollectionKey` now.
- In a list the same mapping, `- k:` with the other lines two columns in, read as `{ k: [1], 2: 3 }` with no error: the item was taken for the key, and its dash was lost. `YamlFormat.format` wrote it as `2: 3`. The key is a list now, so `Yaml.parse` fails with `CollectionKey`, as it does for every such key.
- `YamlFormat.format` writes a list as a key in this form when an anchor or a tag stands behind the `?`, and what it writes reads back now.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such a key, look for a `?` with nothing but an anchor or a tag behind it, a `-` at the same column on the line below, and a list at that column further up. Where the item itself was meant as the key, write it on the line of the `?`. Read a document with a list as a key through `YamlDocument.parse`.
