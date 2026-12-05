---
id: "0049"
title: "YamlLint.fix withholds any fix that changes what the text parses to, a custom rule's included"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.34.0"
  "@effected/app": ">=0.44.0"
  "@effected/config-file": ">=0.39.0"
  "@effected/markdown": ">=0.38.0"
  "@effected/xdg": ">=0.32.0"
  "@effected/changesets": ">=0.16.0"
detect:
  - "YamlLint\\.fix\\("
  - "fix: ?YamlEdit"
  - "YamlRule"
exclude:
  - "*.md"
changesets: ["yaml-composer-lint-fix", "breaking-floor-effected-app", "breaking-floor-effected-config-file", "breaking-floor-effected-markdown", "breaking-floor-effected-xdg", "breaking-floor-effected-changesets"]
---

`YamlLint.fix` applied every non-overlapping fix. It now composes the fixed text again and leaves out any fix that changes the result: node kinds, scalar values, anchors, aliases, tags, or whether the stream parses. Comments, positions and quoting style are not compared. The built-in rules' fixes only touch layout, so their output is the same except where a fix used to corrupt a value.

- **A custom rule whose fix rewrites content is no longer applied.** A rule that replaces `yes` with `true`, renames a key or changes a scalar gets its finding reported by `YamlLint.run` and its fix withheld, and `YamlLint.fix` returns the text without it. Where the search finds a custom `YamlRule` with such a `fix`, apply that edit yourself with `YamlEdit.applyAll`, outside the lint fix, or make it a separate transform.
- A test that expects `YamlLint.fix` to return a value-changing edit must expect the input's value.
- `YamlLint.fixReport(text, rules, config)` answers what happened: the fixed `text`, the `applied` findings, and each `withheld` fix with its reason, `"overlap"`, `"value-change"` or `"unverified"` (the check is bounded, so on input with very many value-changing fixes some are withheld unchecked). Use it where the caller tells the user which fixes were made.
- The peer floors named on the parser entry of this release apply here too: move `@effected/app`, `@effected/config-file`, `@effected/markdown`, `@effected/xdg` and `@effected/changesets` with `@effected/yaml` in one install.

Check `YamlLintFixReport` against the installed package's `.d.ts`.
