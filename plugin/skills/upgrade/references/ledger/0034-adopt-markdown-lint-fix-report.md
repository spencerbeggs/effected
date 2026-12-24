---
id: "0034"
title: "markdown-lint: fixReport withholds a fix that changes the document's content"
kind: adopt
shows: none
applies:
  "@effected/markdown-lint": ">=0.6.0"
  "@effected/changesets": ">=0.27.0"
detect: ["applyFixes", "@effected/changesets"]
exclude: ["*.md"]
closes: ["#1594"]
changesets: ["markdown-lint-fix-report", "breaking-floor-effected-changesets"]
---

- `MarkdownLint.applyFixes` matches markdownlint's own output, which for some rules loses content: a link title, a `mailto:`, a tab-indented code block. Where you write the fixed text back to a file a person owns, call `MarkdownLint.fixReport(source, findings, options?)` instead. It returns `{ text, withheld }`, applies the same fixes, and leaves out any that changes the front matter, a word or its kind, or a link or image destination. Report `withheld` to the user; each entry names its finding and a reason.
- Pass the `dialect` and `frontmatter` the findings were made with in `options`, so the check reads the source the same way.
- `@effected/changesets` now needs `@effected/markdown-lint` at this release. Move both together.
