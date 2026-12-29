---
id: "0093"
title: "yaml: a comment inside a nested flow collection survives a format or an edit, where the document was written broken"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format`, an edit with `YamlFormat.modify` that writes the document again, and `stringify` of a `YamlDocument.YamlDocument` put a `[...]` or `{...}` that stands in another one on a single line, its comments included. A comment runs to the end of its line, so the closing brackets were lost and no reader accepted the text: `x: [a, [1, # c` over `2], 3]` became `x: [a, [   1, # c   2 ], 3]`, with no error.
- Such a collection takes one entry per line now, as does every collection around it, and the comment stays behind its entry. A nested mapping or list that is a value starts on the line below its key. A flow collection with no comment in it is written as before.
- `PnpmWorkspaceFile.write` of `@effected/pnpm` saw the broken text and wrote the whole file again without any comment. It keeps the comments and the flow layout now.
- The search finds each format and edit. Remove a workaround that skips such a file, strips its comments first, or checks that the written text still reads. Update a snapshot of the one-line form.
- Look at YAML files that were formatted or edited before the upgrade: a `[` or `{` followed by three spaces, with a `#` later on the same line, is the damage. The text behind the `#` is still there, so put the line breaks back by hand.
