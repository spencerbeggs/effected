---
id: "0089"
title: "yaml: a list reads back at every `indent`, and three layouts of lists in list items read as YAML reads them"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']", "(^|[^A-Za-z0-9_])indent:[[:space:]]*[1345678]"]
exclude: ["*.md"]
---

- With an `indent` other than 2 the later lines of a list entry stood that many columns past the dash: `[{ a: "x", b: 1 }]` with `indent: 4` was written `- a: x` and then `b: 1` four columns in, which no reader takes, the kit's own included. They stand two columns past the dash at every width now, as the `yaml` npm package writes them. The text of a multi-line string in a list does too. What a key holds is still indented by `indent`.
- Output with `indent: 2`, the default, is the same.
- A list item with two keys that each hold a list at the column of the key was refused with `InvalidIndentation`, though the writer lays it out so by default. It is read now.
- An explicit `?` entry that follows a list held by an earlier key of the same list item was read into that list. It belongs to the list item now. The writer uses this form for a key longer than 1,024 characters.
- An indentation indicator (`- - k: |2`) is counted from the column of the key behind any run of dashes. It was counted from too far left there, and the text came back with extra leading spaces.
- The search finds the code that reads YAML and the places that set another `indent`. Remove a workaround that forces `indent: 2` or a flow layout for lists, renew a snapshot written with another width, and drop a rewrite of a document made only to get past the refusal.
