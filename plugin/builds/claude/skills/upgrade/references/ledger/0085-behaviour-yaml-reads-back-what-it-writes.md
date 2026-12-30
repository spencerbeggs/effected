---
id: "0085"
title: "yaml: a multi-line string at the end of a list reads as an item, and every string is written so that it reads back, whatever the scalar style"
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
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|lockfiles|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']", "defaultScalarStyle"]
exclude: ["*.md"]
---

- A block scalar (`|` or `>`) that ends a list with a key after the list was read as a key itself: `all:` holding `- |` and `x`, with `k: 1` below, gave `{ all: [{ "x\n": null, k: 1 }] }`. Where the list was nested or indented, the text was refused. It reads as `{ all: ["x\n"], k: 1 }` now. `Yaml.stringify` writes this shape for any list whose last item has a line break, so its own output did not read back.
- A block scalar with an indentation indicator (`|2-`) and a longer line of spaces ahead of its text was refused with `InvalidIndentation`. It is read now, and the spaces are part of the value.
- `YamlFormat.format` left a file with either shape alone, because it could not read it. It formats the file now, so expect one diff.
- With `defaultScalarStyle` set to `"single-quoted"`, `"block-literal"` or `"block-folded"`, some strings were written as text that reads back as another string or not at all: one with a carriage return or a control character, one of line breaks only, one whose first line starts with a space in the folded style, and any string in a flow collection in a block style. Each is written in a style that can hold it now, usually double-quoted. The same holds with `forceDefaultStyles` for a string with white space beside a line break, or a line break at its end.
- With a positive `lineWidth`, a line is no longer folded beside a tab.
- Read again each file that was written by one of these packages and holds the first shape, if your code read it and wrote it back: the wrong value may be in it. `git grep -nE '(^| )- [|>][-+0-9]*$' -- '*.yml' '*.yaml'` lists the block scalars in lists.
- The search finds the code that reads or writes YAML, and each forced style. Remove a workaround that appends an item or reorders keys to keep a multi-line string away from the end of a list.
