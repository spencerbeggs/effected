---
id: "0126"
title: "yaml: two anchors or two tags on one node are refused, where the last one won"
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

- `&a &b 1` and `!!str !!int 1` read as `1`, and the first anchor or tag was lost with no error. They fail with `UnexpectedToken` now, in block style, in flow style and at the root, and where a line break stands between the two.
- An anchor and a tag on one node are read as before, in either order. So are two anchors around the start of a mapping, `&a` on the line above the first key and `&b` on the key's line: they belong to two nodes.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. A file that is refused now holds the second anchor or tag at the line and column of the diagnostic: delete one of the two. An alias of the deleted anchor needs the name that is left.
