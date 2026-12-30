---
id: "0177"
title: "yaml: an alias, an anchor or a tag as a key of a flow mapping is written with a space before its colon"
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

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` write `{*a : 2}`, `{!!str : 1}` and `{&x : null}`. They left out the space, and the colon is then a part of the name: `[&a 1, {*a : 2}]` came back as `[&a 1, {*a: 2}]`, which fails with `UndefinedAlias`, `{&x, *x}` came back refused, and `[{!!str : 1}]` came back as a mapping of `"1"` to null with no error. A key with a text or a bracket behind its anchor or tag is written as before.
- The search finds the code that uses the package. Update a snapshot that holds such a key. In a file that was formatted before, look inside `{` and `}` for a `*`, a `&` or a `!` whose name ends in a colon, and put a space before that colon.
