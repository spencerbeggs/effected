---
id: "0239"
title: "markdown-lint: the three span names carry markdown instead of markdown_lint, and MarkdownlintConfigFile.resolve is .load"
kind: breaking
shows: behavioural
applies:
  "@effected/markdown": ">=0.47.0"
detect: ["effected[.]markdown_lint([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- The modules of `@effected/markdown-lint` moved to `@effected/markdown` (entry 0238), and their span names moved with them:

| Old | New |
| --- | --- |
| `effected.markdown_lint.MarkdownLint.lint` | `effected.markdown.MarkdownLint.lint` |
| `effected.markdown_lint.MarkdownlintConfigFile.read` | `effected.markdown.MarkdownlintConfigFile.read` |
| `effected.markdown_lint.MarkdownlintConfigFile.resolve` | `effected.markdown.MarkdownlintConfigFile.load` |

- The lint recorded no attribute, service key or metric of its own, so no other name changes.
- No compiler error marks these. Change each hit in a test, a dashboard, an alert or a sampling rule. Query both names for as long as you keep traces from before the upgrade.
- A filter on the prefix `effected.markdown.` now also matches the lint's spans.
- No pattern finds a name built from parts, or a query kept outside the repository.
