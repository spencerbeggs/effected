---
id: "0100"
title: "yaml: a plain value goes on in a line that starts with an indicator, where the value was cut there"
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

- An unquoted value over several lines may hold a line that starts with an indicator, and four kinds of such a line cut the value with no error. They are text of the value now.
- A line that is only a block scalar header (`|`, `>`, `|-`, `>-`) or starts with one that touches its text (`|y`): `a: x` and then an indented `|` read as `{ a: "x", "": null }`, and as `["x", ""]` in a list. It is `"x |"` now. `| y`, with a space, read right in a mapping, and was refused with `UnexpectedToken` in a list; it is `["x | y"]` now.
- A quoted line: `a: x` and then an indented `'y'` read as `{ a: "x", y: null }` and is `{ a: "x 'y'" }` now, and the same with double quotes. In a flow list, `[x` and then an indented `'y']` was a list of two and is `["x 'y'"]` now.
- A line behind `?`: `a: x` and then an indented `? y` read as `{ a: { x: null, y: null } }` and is `{ a: "x ? y" }` now.
- A line that ends in `- |` or `- >` below plain text at the root, `x` and then `- |`, was refused with `UnexpectedToken` and is `"x - |"` now.
- A plain value of several lines in a flow mapping (`{a: x` and then an indented `y}`) was refused with `MalformedFlowCollection` and is read now.
- Two shapes that were read are refused. A key in a line that goes on with an indicator, `a: x` and then an indented `- y: 1` or `| y: 1`, was text and fails with `UnexpectedToken`. In a list `- y: 1` was text and fails too, and `| y: 1` was refused there before. A second colon in one flow entry, `{a: b: c}` or `[a: b: c]`, read as `{ a: "b", "": "c" }` and fails with `MalformedFlowCollection`.
- A `#` behind a space in such a line starts a comment: `a` and then an indented `- #b` is `"a -"`, where the `#b` was text.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat`, `YamlLint` and `YamlToken` too: such a line is one `scalar` token. Each kit package that reads through it is covered as well: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find a file that reads differently, run `git grep -nE '^[[:space:]]+[|>?'\''"][^:]*$' -- '*.yml' '*.yaml'` and look at the line above each hit: it matters where that line ends in unquoted text. Where the line was meant as an entry of its own, a key or a comma is missing in the file: add it.
