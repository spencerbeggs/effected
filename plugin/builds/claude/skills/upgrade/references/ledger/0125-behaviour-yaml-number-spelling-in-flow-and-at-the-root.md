---
id: "0125"
title: "yaml: the formatter keeps the spelling of a number in a flow collection and at the root, where it rewrote it"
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

- `YamlFormat` and `YamlDocument` write `[1.10, 0x1f]`, `{a: 1e3}` and a root `0o17` as the text spells them. They came out as `[1.1, 31]`, `{a: 1000}` and `15`. A number in block style kept its spelling before.
- The parsed value is the same. `YamlDocument.parse` shows the source text of such a scalar in its `raw` field, which was absent.
- Regenerate stored output of the formatter for such texts, and delete quotes that only kept a version number from losing its zero in a flow list.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. Run the formatter once over the files it owns and look at the diff.
