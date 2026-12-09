---
id: "0028"
title: "github-actions: GitHubMarkdown.code writes a line ending as a space"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["GitHubMarkdown\\.code\\("]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

`GitHubMarkdown.code(text)` in `@effected/github-actions` now writes a line ending inside `text` as a single space. Markdown renders a line ending inside a code span as a space, so the rendered page is unchanged; the Markdown source is not.

For each match, check:

- **A test that asserts the rendered Markdown string** of a multi-line value passed to `code`: the expected string now has a space where it had a line ending.
- **A code span placed in a `GitHubMarkdown.table` cell.** A multi-line value used to come out as `<br>` inside the span, which GitHub shows as literal text. It is now one span on one line. Remove any workaround that stripped or replaced line endings before calling `code`.
- **Text that must keep its lines.** Use `GitHubMarkdown.codeBlock`, outside a table.
