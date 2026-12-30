---
id: "0191"
title: "yaml: a comment behind an indicator keeps its place on every format"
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

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` give the same text when they run on their own output. A comment behind a `-`, a `?` or a `:` used to move once more on the second run. It is above the entry when the content of the entry is on the lines below: `- # c` over `- a` indented is `# c` above `- - a`.
- When nothing follows the indicator, the comment is that entry's own and stays on its line: `- # c` above `- a`, `: # c` below a key that is a list or a mapping, and a comment behind an anchor or a tag with no value.
- A comment below the last entry of a list inside a list goes to the list whose column it has. It went to the innermost one.
- So does a blank line. One below a `-` with no value stays below it, one between a comment and the entry it stands above stays there, and one between a tag or an anchor and its collection is dropped on the first run.
- A blank line between the comment behind a `...` and a document that opens without a `---` stays. So does the header with its blank line above a flow list whose first item is an anchor or a tag alone.
- A line of spaces that belongs to a block scalar is not counted as a blank line below it too, which added one to the text.
- The nodes move with the text: such a comment is the `comment` of the empty node, or the `commentBefore` of the entry. The search finds the code that uses the package. Update a snapshot, and code that reads these fields at such a place.
