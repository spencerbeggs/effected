---
id: "0091"
title: "yaml: a block scalar with no body ends at the next line of the collection it stands in, where it took that line as its text"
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
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- A `|` or `>` with nothing under it, or only blank lines, inside a list item or a nested mapping took the next entry as its text: `- a: |` and then `b: 1` at the column of `a` read as `[{ a: "b: 1\n" }]`. It reads as `[{ a: "", b: 1 }]` now. The entry was missing from the value and no error was reported.
- With `|+` or `>+` each blank line under the header is one line break of the value, and the entry after them is read as an entry. With no indicator or with `-` the value is the empty string.
- An indentation indicator behind a tag, an anchor or a comment line (`- a: !!str |2`) counts from the column of the key. The body ran on into the next entry there, was refused, or read as the empty string when the anchor or the comment held a `-` or a `:`.
- A line of only tabs in place of a body is refused after `|+` and `>+` at the root, as it was after `|`. Under a nested key or dash such a line is the body where it stands at the column of that key or dash: it took the entry after it into the text, and that entry is read as an entry now. Left of that column it was read as the text and is refused now.
- A body has to stand deeper than the key or the dash it belongs to. Text at that column, or left of it but still indented, was read as the body and is refused now: `- run: |` with `echo hi` under the `r` of `run` fails with a `YamlParseError` whose diagnostic is `UnexpectedToken` at the first line of the text. A loader of `@effected/config-file` or `@effected/pnpm` fails with its own error around it. Indent the text at least one column deeper than the key in the YAML file.
- Two such texts are not refused. One that looks like an entry (`npm: ci`) is an entry of the collection now, and one under a dash of a list in a list (`- - |`) is an item of the outer list. Indent these too.
- A body that stands deeper than its key or dash reads the same.
- The search finds the code that reads YAML. No search of single lines finds the YAML itself: look in the files that code reads for a line that ends with `|` or `>`, with or without `+`, `-` or a digit, where the next line with text is not deeper than the key or dash of that line. There, a value that was text is a mapping entry now, so a schema that failed on a missing key can pass, and one that accepted the text can fail. Indent the text deeper than the key where it was meant as the body.
